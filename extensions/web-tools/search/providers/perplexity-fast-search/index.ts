import type { SearchProvider } from "../../types.js";
import { readResults, type HttpClient } from "../http.js";

export const perplexity = { id: "perplexity-fast-search", name: "Perplexity Fast Search" } as const;

/**
 * [Perplexity Search API](https://docs.perplexity.ai/api-reference/search-post)
 * in [Fast mode](https://docs.perplexity.ai/docs/search/fast-search).
 */
export function createPerplexityFastSearch(apiKey: string, postJson: HttpClient): SearchProvider {
	return {
		...perplexity,
		async search(query, { limit, signal }) {
			const { results } = await postJson({
				name: perplexity.name,
				url: "https://api.perplexity.ai/search",
				headers: {
					Authorization: `Bearer ${apiKey}`,
					"Content-Type": "application/json",
					Accept: "application/json",
				},
				body: {
					query,
					search_type: "fast",
					max_results: limit,
					max_tokens_per_page: 128,
				},
				signal,
			});

			return { results: readResults(perplexity.name, results, "snippet") };
		},
	};
}
