import { DEFAULT_MAX_BYTES, type AgentToolResult } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { formatTruncationNotice, limitText, makePrefixPreview } from "../shared/output.js";
import { SearchError } from "./errors.js";
import type { Details, SearchPage, SearchResult } from "./types.js";

export const outputSchema = Type.Object({
	provider: Type.String(),
	query: Type.String(),
	cached: Type.Boolean(),
	results: Type.Array(
		Type.Object({
			title: Type.String(),
			url: Type.String(),
			snippet: Type.Optional(Type.String()),
		}),
	),
	searchUrl: Type.Optional(Type.String()),
	stderr: Type.Optional(Type.String()),
	truncated: Type.Optional(Type.Boolean()),
});

export type SearchOutput = Static<typeof outputSchema>;

export type NormalizedPage = SearchPage & { readonly truncated?: boolean };

function normalizeWhitespace(value: string): string {
	return value.replace(/\s+/gu, " ").trim();
}

function normalizeUrl(value: string): string | undefined {
	const url = URL.parse(value.trim());
	if (!url || (url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
		return undefined;
	}
	return url.href;
}

export function normalizeResults(rows: readonly SearchResult[], limit: number): SearchResult[] {
	const results: SearchResult[] = [];
	const seen = new Set<string>();
	for (const row of rows) {
		const title = normalizeWhitespace(row.title);
		const url = normalizeUrl(row.url);
		if (!title || !url || seen.has(url)) continue;

		const snippet = row.snippet && normalizeWhitespace(row.snippet);
		seen.add(url);
		results.push({ title, url, ...(snippet ? { snippet } : {}) });
		if (results.length === limit) break;
	}
	return results;
}

/** Cache only normalized provider data, never the request, credentials or raw response. */
export function normalizePage(page: SearchPage, limit: number): NormalizedPage {
	const searchUrl = page.searchUrl && normalizeUrl(page.searchUrl);
	const diagnostic = page.stderr ? limitText(page.stderr, formatTruncationNotice("Search diagnostic")) : undefined;
	return {
		results: normalizeResults(page.results, limit),
		...(searchUrl ? { searchUrl } : {}),
		...(diagnostic ? { stderr: diagnostic.text } : {}),
		...(diagnostic?.truncation.truncated ? { truncated: true } : {}),
	};
}

function formatResults(output: SearchOutput, empty: boolean): string {
	const rows = output.results.map(({ title, url, snippet }, index) => {
		const lines = [`${index + 1}. ${title}`, `   ${url}`];
		if (snippet) lines.push(`   ${snippet}`);
		return lines.join("\n");
	});
	if (empty) rows.push("No search results found.");
	if (output.truncated) rows.push(formatTruncationNotice("Search results"));
	return rows.join("\n\n");
}

function shorten(value: string, excess: number): string {
	return makePrefixPreview(value, Buffer.byteLength(value) - excess).content.trimEnd();
}

/** Preserve rank and whole URLs. Each pass removes data from the least important remaining field. */
function trimOutput(output: SearchOutput, excess: number): void {
	if (output.stderr) {
		output.stderr = shorten(output.stderr, excess);
		if (!output.stderr) delete output.stderr;
		return;
	}
	const row = output.results.findLast((result) => result.snippet);
	if (row?.snippet) {
		row.snippet = shorten(row.snippet, excess);
		if (!row.snippet) delete row.snippet;
	} else if (output.results.length) {
		output.results.pop();
	} else if (output.searchUrl) {
		delete output.searchUrl;
	} else {
		throw new SearchError("invalid-response", "Search metadata exceeds the output limit");
	}
}

type SearchMetadata = Pick<Details, "provider" | "query" | "limit" | "cached" | "elapsedMs">;

export function createSearchResult(page: NormalizedPage, metadata: SearchMetadata): AgentToolResult<Details> {
	const { provider, query, limit, cached, elapsedMs } = metadata;
	// Never shorten a row in the cache: a later call may ask for a different slice.
	const output: SearchOutput = {
		provider,
		query,
		cached,
		results: page.results.slice(0, limit).map((row) => ({ ...row })),
		...(page.searchUrl ? { searchUrl: page.searchUrl } : {}),
		...(page.stderr ? { stderr: page.stderr } : {}),
		...(page.truncated ? { truncated: true } : {}),
	};

	const originalResultCount = output.results.length;

	// Normalized rows are single-line fields, so even 20 rows fit the line budget.
	// Details contain the entire structured result, including JSON escaping.
	function measure(candidate: SearchOutput) {
		const text = formatResults(candidate, originalResultCount === 0);
		const bytes = Buffer.byteLength(text);
		const details = { ...candidate, limit, elapsedMs, bytes, originalResultCount };
		const excess = Math.max(bytes, Buffer.byteLength(JSON.stringify(details))) - DEFAULT_MAX_BYTES;
		return { text, details, excess };
	}

	let measured = measure(output);
	if (measured.excess > 0) {
		output.truncated = true;
		// A title and URL that cannot fit alone must not crowd out later rows.
		// Snippets and diagnostics can still be shortened, so ignore them here.
		output.results = output.results.filter(({ title, url }) => {
			const single = { ...output, results: [{ title, url }], stderr: undefined };
			return measure(single).excess <= 0;
		});
		measured = measure(output);
	}

	while (measured.excess > 0) {
		trimOutput(output, measured.excess);
		measured = measure(output);
	}
	return { content: [{ type: "text", text: measured.text }], structuredContent: output, details: measured.details };
}
