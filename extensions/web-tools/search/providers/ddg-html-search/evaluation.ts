import type { Execution } from "../../../shared/obscura.js";
import { SearchError } from "../../errors.js";
import { MAX_RESULTS } from "../../parameters.js";
import { isRecord, type SearchResult } from "../../types.js";
import { buildSearchUrl, resolveResults, type UntrustedResult } from "./urls.js";

const SEARCH_HOSTNAME = buildSearchUrl("").hostname;

export const SEARCH_EVALUATION_SCRIPT = `(() => {
	const challenge = Boolean(document.querySelector(
		"#challenge-form, .anomaly-modal__modal, .anomaly-modal__challenge, form[action*='anomaly.js']",
	));
	const results = Array.from(document.querySelectorAll("a.result__a"))
		.slice(0, ${MAX_RESULTS})
		.map((link) => {
			const container = link.closest(".result");
			const snippet = container?.querySelector(".result__snippet");
			return {
				title: link.textContent ?? "",
				href: link.getAttribute("href") ?? "",
				snippet: snippet?.textContent ?? "",
			};
		});
	return { pageUrl: location.href, challenge, results };
})()`;

function throwObscuraFailure(reason: string): never {
	throw new SearchError("invalid-response", `DuckDuckGo search failed through Obscura: ${reason}`);
}

export function readEvaluation(output: Execution["output"]): SearchResult[] {
	if (output.truncated) {
		return throwObscuraFailure("Obscura returned truncated evaluation output");
	}

	let record: unknown;
	try {
		record = JSON.parse(output.text);
	} catch {
		return throwObscuraFailure("Obscura returned invalid JSON");
	}

	if (!isRecord(record)) return throwObscuraFailure("Obscura returned an invalid evaluation object");
	if (typeof record.pageUrl !== "string") {
		return throwObscuraFailure("Obscura returned an invalid pageUrl field");
	}
	if (typeof record.challenge !== "boolean") {
		return throwObscuraFailure("Obscura returned an invalid challenge field");
	}
	if (!Array.isArray(record.results) || record.results.length > MAX_RESULTS) {
		return throwObscuraFailure("Obscura returned an invalid results field");
	}

	const results: UntrustedResult[] = record.results.map((rawResult: unknown) => {
		if (!isRecord(rawResult)) return throwObscuraFailure("Obscura returned an invalid search result");
		if (
			typeof rawResult.title !== "string" ||
			typeof rawResult.href !== "string" ||
			(rawResult.snippet !== undefined && typeof rawResult.snippet !== "string")
		) {
			return throwObscuraFailure("Obscura returned invalid search result fields");
		}

		return {
			title: rawResult.title,
			href: rawResult.href,
			...(rawResult.snippet === undefined ? {} : { snippet: rawResult.snippet }),
		};
	});

	validateFinalHost(record.pageUrl);
	if (record.challenge) {
		throw new SearchError("challenge", "DuckDuckGo blocked the search with an anti-bot challenge");
	}

	return resolveResults(results);
}

function validateFinalHost(pageUrl: string): void {
	let url: URL;
	try {
		url = new URL(pageUrl);
	} catch {
		throwObscuraFailure("Obscura returned an invalid final page URL");
	}

	if (url.hostname !== SEARCH_HOSTNAME) {
		throwObscuraFailure(`Obscura returned an unexpected final host: ${url.hostname || "missing host"}`);
	}
}
