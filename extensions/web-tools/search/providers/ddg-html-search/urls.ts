import type { SearchResult } from "../../types.js";

/** Untrusted links from DuckDuckGo's evaluation script, including relative and redirected URLs. */
export type UntrustedResult = {
	title: string;
	href: string;
	snippet?: string;
};

const DUCKDUCKGO_ORIGIN = "https://html.duckduckgo.com";
const SEARCH_URL = `${DUCKDUCKGO_ORIGIN}/html/`;

export function buildSearchUrl(query: string): URL {
	const url = new URL(SEARCH_URL);
	url.searchParams.set("q", query);
	url.searchParams.set("kl", "wt-wt");
	url.searchParams.set("kp", "-1");
	return url;
}

function isDuckDuckGoHost(hostname: string): boolean {
	return hostname === "duckduckgo.com" || hostname.endsWith(".duckduckgo.com");
}

function resolveResultUrl(href: string): string | undefined {
	const link = href.trim();
	if (!link) return undefined;
	const url = URL.parse(link, DUCKDUCKGO_ORIGIN);
	if (!url) return undefined;
	if (isDuckDuckGoHost(url.hostname) && url.pathname === "/l/") {
		const target = url.searchParams.get("uddg");
		if (target) return URL.parse(target)?.href;
	}
	return url.href;
}

export function resolveResults(rawResults: readonly UntrustedResult[]): SearchResult[] {
	const results: SearchResult[] = [];
	for (const { title, href, snippet } of rawResults) {
		const url = resolveResultUrl(href);
		if (url) results.push({ title, url, snippet });
	}
	return results;
}
