import assert from "node:assert/strict";
import test from "node:test";
import type { AgentToolResult, Theme } from "@earendil-works/pi-coding-agent";
import {
	renderFetchCall as renderWebFetchCall,
	renderFetchResult as renderWebFetchResult,
} from "../extensions/web-tools/fetch/render.ts";
import type { Details as WebFetchDetails } from "../extensions/web-tools/fetch/types.ts";
import {
	renderSearchCall as renderWebSearchCall,
	renderSearchResult as renderWebSearchResult,
} from "../extensions/web-tools/search/render.ts";
import type { Details as SearchDetails } from "../extensions/web-tools/search/types.ts";
import type { RenderContext } from "../extensions/web-tools/shared/render.ts";

const theme = {
	fg: (_color: string, text: string) => text,
	bold: (text: string) => text,
} satisfies Pick<Theme, "fg" | "bold">;

const renderContext: RenderContext = {
	isError: false,
	keyHint: (_keybinding, description) => `ctrl+o ${description}`,
};

function renderLines(component: { render(width: number): readonly string[] }): string[] {
	return component.render(500).map((line) => line.trimEnd());
}

function createSearchResult(overrides: Partial<SearchDetails> = {}): AgentToolResult<SearchDetails> {
	return {
		content: [{ type: "text", text: "1. pnpm\n   https://pnpm.io/" }],
		details: {
			provider: "ddg-html-search",
			searchUrl: "https://html.duckduckgo.com/html/?q=pnpm",
			bytes: 123,
			originalResultCount: overrides.results?.length ?? 1,
			results: [{ title: "pnpm", url: "https://pnpm.io/" }],
			query: "pnpm",
			limit: 10,
			cached: true,
			elapsedMs: 3,
			...overrides,
		},
	};
}

function createFetchResult(): AgentToolResult<WebFetchDetails> {
	return {
		content: [{ type: "text", text: "# Example\n\nFetched page content" }],
		details: {
			url: "https://example.com/",
			waitUntil: "load",
			wait: 5,
			timeout: 30,
			stealth: true,
			proxy: false,
			mode: "dump",
			dump: "markdown",
			bytes: 2048,
			elapsedMs: 750,
			truncated: false,
		},
	};
}

test("renders the web_search query", () => {
	const component = renderWebSearchCall({ query: "pnpm docs" }, theme);

	const lines = renderLines(component);

	assert.deepEqual(lines, ["Web Search pnpm docs"]);
});

test("hides web_search content when collapsed", () => {
	const result = createSearchResult({
		results: [
			{ title: "pnpm", url: "https://pnpm.io/" },
			{ title: "Docs", url: "https://pnpm.io/motivation" },
		],
		cached: false,
		elapsedMs: 42,
	});

	const component = renderWebSearchResult(
		result,
		{ expanded: false, isPartial: false },
		theme,
		renderContext,
		"DuckDuckGo",
	);

	assert.deepEqual(renderLines(component), ["✓ · DuckDuckGo · 2 results · 123B output · 42ms (ctrl+o to expand)"]);
});

for (const [scenario, details, expected] of [
	["omits every row", { originalResultCount: 2, truncated: true }, /^Results omitted · /u],
	["finds nothing", { originalResultCount: 0 }, /^No results · /u],
	["only truncates diagnostics", { originalResultCount: 0, truncated: true, stderr: "warning" }, /^No results · /u],
] as const) {
	test(`labels the summary correctly when web_search ${scenario}`, () => {
		const result = createSearchResult({ results: [], ...details });

		const component = renderWebSearchResult(result, { expanded: false, isPartial: false }, theme, renderContext);

		assert.match(renderLines(component)[0], expected);
	});
}

test("shows web_search content when expanded", () => {
	const result = createSearchResult();

	const component = renderWebSearchResult(
		result,
		{ expanded: true, isPartial: false },
		theme,
		renderContext,
		"DuckDuckGo",
	);

	assert.deepEqual(renderLines(component), [
		"✓ · DuckDuckGo · 1 result · 123B output · 3ms · cached",
		"1. pnpm",
		"   https://pnpm.io/",
	]);
});

test("renders the web_fetch request URL", () => {
	const component = renderWebFetchCall({ url: "https://example.com/docs" }, theme);

	const lines = renderLines(component);

	assert.deepEqual(lines, ["Web Fetch https://example.com/docs"]);
});

test("percent-encodes control characters in valid URLs", () => {
	const component = renderWebFetchCall({ url: "https://example.com/\u001b]52;c;SGVsbG8=\u0007/end" }, theme);

	const lines = renderLines(component);

	assert.deepEqual(lines, ["Web Fetch https://example.com/%1B]52;c;SGVsbG8=%07/end"]);
});

test("escapes control characters in invalid URLs", () => {
	const component = renderWebFetchCall({ url: "invalid\u001b[31m\nurl\u009d\u202e" }, theme);

	const lines = renderLines(component);

	assert.deepEqual(lines, ["Web Fetch invalid\\u001B[31m\\u000Aurl\\u009D\\u202E"]);
});

test("hides web_fetch content when collapsed", () => {
	const result = createFetchResult();

	const component = renderWebFetchResult(result, { expanded: false, isPartial: false }, theme, renderContext);

	assert.deepEqual(renderLines(component), ["✓ markdown · 2.0KB output · 750ms (ctrl+o to expand)"]);
});

test("shows web_fetch content when expanded", () => {
	const result = createFetchResult();

	const component = renderWebFetchResult(result, { expanded: true, isPartial: false }, theme, renderContext);

	assert.deepEqual(renderLines(component), [
		"✓ markdown · 2.0KB output · 750ms",
		"# Example",
		"",
		"Fetched page content",
	]);
});

test("omits expand hint when collapsed result has no text output", () => {
	const fetchResult = { ...createFetchResult(), content: [] };
	const searchResult = { ...createSearchResult(), content: [] };

	const fetchComponent = renderWebFetchResult(
		fetchResult,
		{ expanded: false, isPartial: false },
		theme,
		renderContext,
	);
	const searchComponent = renderWebSearchResult(
		searchResult,
		{ expanded: false, isPartial: false },
		theme,
		renderContext,
		"DuckDuckGo",
	);

	assert.deepEqual(renderLines(fetchComponent), ["✓ markdown · 2.0KB output · 750ms"]);
	assert.deepEqual(renderLines(searchComponent), ["✓ · DuckDuckGo · 1 result · 123B output · 3ms · cached"]);
});
