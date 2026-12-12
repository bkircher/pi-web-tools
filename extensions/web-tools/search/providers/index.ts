import type { Exec } from "../../shared/obscura.js";
import type { SearchPolicy } from "../runner.js";
import type { SearchProvider } from "../types.js";
import { brave, createBraveSearch } from "./brave-search/index.js";
import { createDdgHtmlSearch, ddg, ddgPolicy, type RunObscura } from "./ddg-html-search/index.js";
import { createHttpClient, type HttpOptions } from "./http.js";
import { createPerplexityFastSearch, perplexity } from "./perplexity-fast-search/index.js";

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
		policy: ddgPolicy,
		create: () => createDdgHtmlSearch(exec, runObscura),
	});
	providers.set(perplexity.id, {
		name: perplexity.name,
		requiresApiKey: true,
		create: (apiKey) => createPerplexityFastSearch(apiKey, postJson),
	});

	return { defaultId: brave.id, providers };
}
