import timers from "node:timers/promises";
import { SearchError, throwIfAborted, waitFor } from "./errors.js";
import { normalizePage, type NormalizedPage } from "./results.js";
import type { SearchOptions, SearchProvider } from "./types.js";

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

type CacheEntry = { expiresAt: number; page: NormalizedPage };
type SearchResponse = { page: NormalizedPage; cached: boolean };

export interface SearchPolicy {
	readonly fixedLimit?: number;
	readonly normalizeQuery?: (query: string) => string;
	readonly schedule?: ReturnType<typeof createScheduler>;
}

/** By default only identical keys queue. A paced scheduler shares one queue across all keys. */
export function createScheduler(pacing?: { intervalMs: number }) {
	const pending = new Map<string, Promise<void>>();
	let lastStartedAt = -Infinity;

	return function schedule(
		key: string,
		signal: AbortSignal,
		lookup: () => NormalizedPage | undefined,
		load: () => Promise<NormalizedPage>,
	): Promise<SearchResponse> {
		const lane = pacing ? "" : key;
		const previous = pending.get(lane);
		const operation = Promise.resolve(previous).then(async () => {
			throwIfAborted(signal);
			const hit = lookup();
			if (hit) return { page: hit, cached: true };

			if (pacing && previous) {
				const waitMs = lastStartedAt + pacing.intervalMs - Date.now();
				if (waitMs > 0) await timers.setTimeout(waitMs, undefined, { signal });
				throwIfAborted(signal);
			}

			lastStartedAt = Date.now();
			return { page: await load(), cached: false };
		});

		// The caller can leave immediately. The queue must wait for the real
		// operation, including cleanup of a cancelled process, to settle.
		function release() {
			if (pending.get(lane) === tail) pending.delete(lane);
		}
		const tail = operation.then(release, release);
		pending.set(lane, tail);
		return waitFor(operation, signal);
	};
}

/** One cache and one default scheduler per tool registration. */
export function createSearchRunner() {
	const cache = new Map<string, CacheEntry>();
	const scheduleByKey = createScheduler();

	return async function run(
		provider: SearchProvider,
		query: string,
		{ limit, signal, cwd }: SearchOptions,
		policy: SearchPolicy = {},
	): Promise<SearchResponse> {
		throwIfAborted(signal);
		const providerLimit = policy.fixedLimit ?? limit;
		const key = JSON.stringify([provider.id, policy.normalizeQuery?.(query) ?? query, providerLimit]);

		function lookup(): NormalizedPage | undefined {
			const entry = cache.get(key);
			if (!entry) return undefined;
			cache.delete(key);
			if (entry.expiresAt <= Date.now()) return undefined;
			cache.set(key, entry); // Refresh LRU order, not the expiration time.
			return entry.page;
		}

		async function load(): Promise<NormalizedPage> {
			const response = await provider.search(query, { limit: providerLimit, signal, cwd });
			throwIfAborted(signal);
			const page = normalizePage(response, providerLimit);
			throwIfAborted(signal);
			cache.set(key, { page, expiresAt: Date.now() + CACHE_TTL_MS });
			if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
			return page;
		}

		const hit = lookup();
		if (hit) return { page: hit, cached: true };
		try {
			const schedule = policy.schedule ?? scheduleByKey;
			const result = await schedule(key, signal, lookup, load);
			throwIfAborted(signal);
			return result;
		} catch (error) {
			throwIfAborted(signal);
			if (error instanceof SearchError) throw error;
			throw new SearchError("transport", `${provider.name} search failed`);
		}
	};
}
