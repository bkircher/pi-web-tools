import { SearchError } from "../../errors.js";
import { isRecord, type SearchProvider } from "../../types.js";
import { readResults, type HttpClient } from "../http.js";

export const brave = { id: "brave-search", name: "Brave Search" } as const;
const MAX_QUERY_WORDS = 75;

/**
 * [Brave Web Search](https://api-dashboard.search.brave.com/api-reference/web/search/get/index.html.md)
 * via [POST](https://api-dashboard.search.brave.com/api-reference/web/search/post/index.html.md).
 */
export function createBraveSearch(apiKey: string, postJson: HttpClient): SearchProvider {
	return {
		...brave,
		async search(query, { limit, signal }) {
			if (query.split(/\s+/u).length > MAX_QUERY_WORDS) {
				throw new SearchError("invalid-input", `${brave.name} queries must not exceed ${MAX_QUERY_WORDS} words`);
			}

			const { type, web } = await postJson({
				name: brave.name,
				url: "https://api.search.brave.com/res/v1/web/search",
				headers: {
					"X-Subscription-Token": apiKey,
					"Content-Type": "application/json",
					Accept: "application/json",
				},
				body: {
					q: query,
					count: limit,
					result_filter: ["web"],
					text_decorations: false,
					extra_snippets: false,
				},
				signal,
			});

			if (type !== "search" || (web != null && !isRecord(web))) {
				throw new SearchError("invalid-response", `${brave.name} returned an invalid response`);
			}
			return { results: web == null ? [] : readResults(brave.name, web.results, "description") };
		},
	};
}
