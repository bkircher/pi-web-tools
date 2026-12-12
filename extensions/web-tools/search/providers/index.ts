import type { Exec } from "../../shared/obscura.js";
import { searchDuckDuckGo, type RunObscura } from "../execute.js";
import { MAX_RESULTS } from "../parameters.js";
import { createScheduler, type SearchPolicy } from "../runner.js";
import type { SearchProvider } from "../types.js";
import { brave, createBraveSearch } from "./brave-search.js";
import { createHttpClient, type HttpOptions } from "./http.js";

type ProviderFactory = {
	readonly name: string;
	readonly policy?: SearchPolicy;
} & (
	| { readonly requiresApiKey: true; create(apiKey: string): SearchProvider }
	| { readonly requiresApiKey?: false; create(): SearchProvider }
);

export interface ProviderRegistry {
	readonly defaultId: string;
	readonly providers: ReadonlyMap<string, ProviderFactory>;
}

export interface ProviderDependencies extends HttpOptions {
	runObscura?: RunObscura;
}

const ddg = { id: "ddg-html-search", name: "DuckDuckGo" };
const scheduleDdg = createScheduler({ intervalMs: 1000 });

export function createProviderRegistry(
	exec: Exec,
	{ runObscura, fetch, deadline }: ProviderDependencies,
): ProviderRegistry {
	const postJson = createHttpClient({ fetch, deadline });
	const providers = new Map<string, ProviderFactory>();
	providers.set(brave.id, {
		name: brave.name,
		requiresApiKey: true,
		create: (apiKey) => createBraveSearch(apiKey, postJson),
	});
	providers.set(ddg.id, {
		name: ddg.name,
		policy: {
			fixedLimit: MAX_RESULTS,
			normalizeQuery: (query) => query.replace(/\s+/gu, " ").toLowerCase(),
			schedule: scheduleDdg,
		},
		create: () => ({
			...ddg,
			search: (query, { cwd, signal }) => searchDuckDuckGo(query, { exec, cwd, signal, runObscura }),
		}),
	});

	return { defaultId: brave.id, providers };
}
