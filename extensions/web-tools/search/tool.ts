import { setTimeout as delay } from "node:timers/promises";
import type { JsonValue } from "@earendil-works/pi-ai";
import type { AgentToolResult, ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { searchDuckDuckGo, type RunObscura } from "./execute.js";
import { DEFAULT_RESULT_LIMIT, parameters } from "./parameters.js";
import { renderSearchCall, renderSearchResult } from "./render.js";
import type { Details, ResponseData, Result } from "./types.js";

type CacheEntry = {
	expiresAt: number;
	response: ResponseData;
};

type SearchCache = Map<string, CacheEntry>;

type CachedResponse = {
	response: ResponseData;
	cached: boolean;
};

type ScheduledOperation<T> = { status: "complete"; value: T } | { status: "ready"; execute: () => Promise<T> };

type SearchToolOptions = {
	runObscura?: RunObscura;
};

const CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;
const MIN_QUEUED_SEARCH_INTERVAL_MS = 1000;

function createCancellationError(): Error {
	return new Error("DuckDuckGo search was cancelled");
}

function throwIfCancelled(signal: AbortSignal | undefined): void {
	if (signal?.aborted) throw createCancellationError();
}

function raceWithCancellation<T>(operation: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (!signal) return operation;

	const { promise: cancellation, reject } = Promise.withResolvers<never>();
	const onAbort = () => reject(createCancellationError());
	signal.addEventListener("abort", onAbort, { once: true });
	if (signal.aborted) onAbort();

	return Promise.race([operation, cancellation]).finally(() => {
		signal.removeEventListener("abort", onAbort);
	});
}

let searchQueue: Promise<void> = Promise.resolve();
let activeOrQueuedSearches = 0;
let lastSearchStartedAt = 0;

function cacheKey(query: string): string {
	return query.trim().replace(/\s+/g, " ").toLowerCase();
}

function getCached(cache: SearchCache, query: string): ResponseData | undefined {
	const key = cacheKey(query);
	const entry = cache.get(key);
	if (!entry) return undefined;
	if (entry.expiresAt <= Date.now()) {
		cache.delete(key);
		return undefined;
	}

	// Refresh insertion order for simple LRU behavior.
	cache.delete(key);
	cache.set(key, entry);
	return entry.response;
}

function setCached(cache: SearchCache, query: string, response: ResponseData): void {
	cache.set(cacheKey(query), {
		expiresAt: Date.now() + CACHE_TTL_MS,
		response,
	});

	while (cache.size > MAX_CACHE_ENTRIES) {
		const oldestKey = cache.keys().next().value;
		if (oldestKey === undefined) break;
		cache.delete(oldestKey);
	}
}

function scheduleSearch<T>(signal: AbortSignal | undefined, prepare: () => ScheduledOperation<T>): Promise<T> {
	const mustWaitForInterval = activeOrQueuedSearches > 0;
	activeOrQueuedSearches += 1;

	const queuedResult = searchQueue.then(async () => {
		throwIfCancelled(signal);
		const operation = prepare();
		if (operation.status === "complete") return operation.value;

		if (mustWaitForInterval) {
			const waitMs = Math.max(0, lastSearchStartedAt + MIN_QUEUED_SEARCH_INTERVAL_MS - Date.now());
			if (waitMs > 0) await delay(waitMs, undefined, { signal });
			throwIfCancelled(signal);
		}

		lastSearchStartedAt = Date.now();
		return operation.execute();
	});

	searchQueue = queuedResult
		.then(() => undefined)
		.finally(() => {
			activeOrQueuedSearches -= 1;
		})
		.catch(() => undefined);
	return raceWithCancellation(queuedResult, signal);
}

function getSearchResponse(
	cache: SearchCache,
	query: string,
	signal: AbortSignal | undefined,
	load: () => Promise<ResponseData>,
): Promise<CachedResponse> {
	throwIfCancelled(signal);
	const cachedResponse = getCached(cache, query);
	if (cachedResponse) return Promise.resolve({ response: cachedResponse, cached: true });

	return scheduleSearch<CachedResponse>(signal, () => {
		const queuedResponse = getCached(cache, query);
		if (queuedResponse) {
			return { status: "complete", value: { response: queuedResponse, cached: true } };
		}

		return {
			status: "ready",
			execute: async () => {
				const response = await load();
				setCached(cache, query, response);
				return { response, cached: false };
			},
		};
	});
}

function formatResults(results: Result[]): string {
	return results
		.map((result, index) => {
			const lines = [`${index + 1}. ${result.title}`, `   ${result.url}`];
			if (result.snippet) lines.push(`   ${result.snippet}`);
			return lines.join("\n");
		})
		.join("\n\n");
}

export const outputSchema = Type.Object({
	query: Type.String(),
	searchUrl: Type.String(),
	cached: Type.Boolean(),
	results: Type.Array(
		Type.Object({
			title: Type.String(),
			url: Type.String(),
			snippet: Type.Optional(Type.String()),
		}),
	),
	stderr: Type.Optional(Type.String()),
});

export type SearchOutput = Static<typeof outputSchema>;

/**
 * Create the `web_search` tool, which searches DuckDuckGo through Obscura.
 */
export function createSearchTool(
	pi: Pick<ExtensionAPI, "exec">,
	options: SearchToolOptions = {},
): ToolDefinition<typeof parameters, Details> {
	const cache: SearchCache = new Map();

	return {
		name: "web_search",
		label: "Web Search",
		description:
			"Search the web using DuckDuckGo HTML search through Obscura. Returns result titles, URLs, and snippets; does not fetch result pages.",
		promptSnippet: "Search the web with DuckDuckGo and return titles, URLs, and snippets.",
		promptGuidelines: [
			"Use web_search when the user asks for current or external web information that is not available in the repository.",
			"When using web_search results in an answer, cite the relevant result URLs.",
		],
		parameters,
		outputSchema,
		annotations: {
			readOnlyHint: true,
			destructiveHint: false,
			openWorldHint: true,
		},

		async execute(_toolCallId, params, signal, _onUpdate, ctx): Promise<AgentToolResult<Details>> {
			const query = params.query.trim();
			const limit = params.limit ?? DEFAULT_RESULT_LIMIT;
			if (!query) throw new Error("Search query must not be empty");

			const startedAt = Date.now();
			const { response, cached } = await getSearchResponse(cache, query, signal, () =>
				searchDuckDuckGo(query, {
					exec: (command, args, executeOptions) => pi.exec(command, args, executeOptions),
					cwd: ctx.cwd,
					signal,
					runObscura: options.runObscura,
				}),
			);
			const results = response.results.slice(0, limit);
			const details: Details = {
				...response,
				query,
				limit,
				cached,
				elapsedMs: Date.now() - startedAt,
				results,
			};

			const structuredContent: SearchOutput = {
				query,
				searchUrl: response.searchUrl,
				cached,
				results,
				...(response.stderr ? { stderr: response.stderr } : {}),
			};

			if (results.length === 0) {
				return {
					content: [{ type: "text", text: "No search results found." }],
					details,
					structuredContent: structuredContent as JsonValue,
				};
			}

			return {
				content: [{ type: "text", text: formatResults(results) }],
				details,
				structuredContent: structuredContent as JsonValue,
			};
		},

		renderCall: renderSearchCall,
		renderResult: renderSearchResult,
	};
}

/**
 * Register the `web_search` tool, which searches DuckDuckGo through Obscura.
 */
export function registerTool(pi: ExtensionAPI): void {
	pi.registerTool(createSearchTool(pi));
}
