import type { SearchOutput } from "./results.js";

export interface SearchResult {
	readonly title: string;
	readonly url: string;
	readonly snippet?: string;
}

export interface SearchOptions {
	/** Requested maximum, 1–20. Returning fewer results is valid. */
	readonly limit: number;
	/** Stop all work on abort. Never return partial success. */
	readonly signal: AbortSignal;
	/** Local working directory for process-backed providers. Never send it. */
	readonly cwd: string;
}

export interface SearchPage {
	/** In provider rank order. An empty array means a successful search. */
	readonly results: readonly SearchResult[];
	/** Optional public, human-openable results page, never an API endpoint. */
	readonly searchUrl?: string;
	/** Optional display-safe diagnostic from a local process. */
	readonly stderr?: string;
}

export interface SearchProvider {
	/** Stable configuration and cache identity, e.g. "brave-search". */
	readonly id: string;
	/** Short, non-secret display name for Pi. */
	readonly name: string;
	/** Search once for a validated query. Reject on failure or cancellation. */
	search(query: string, options: SearchOptions): Promise<SearchPage>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type Details = SearchOutput & {
	limit: number;
	/** Results within the requested limit, before output truncation. */
	originalResultCount: number;
	elapsedMs: number;
	bytes: number;
};
