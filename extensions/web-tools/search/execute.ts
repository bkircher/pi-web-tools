import {
	calculateProcessTimeoutSeconds,
	execute,
	ObscuraError,
	type Exec,
	type Execution,
	type Request,
} from "../shared/obscura.js";
import { formatTruncationNotice, limitText } from "../shared/output.js";
import { buildSearchUrl, resolveResults, type UntrustedResult } from "./duckduckgo.js";
import { cancellationError, SearchError } from "./errors.js";
import { MAX_RESULTS } from "./parameters.js";
import { isRecord, type SearchPage } from "./types.js";

type EvaluationData = {
	pageUrl: string;
	challenge: boolean;
	results: UntrustedResult[];
};

export type RunObscura = typeof execute;

const SEARCH_HOSTNAME = buildSearchUrl("").hostname;
const SEARCH_NAVIGATION_TIMEOUT_SECONDS = 10;

const SEARCH_EVALUATION_SCRIPT = `(() => {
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

function parseEvaluation(execution: Execution): EvaluationData {
	if (execution.output.truncated) {
		return throwObscuraFailure("Obscura returned truncated evaluation output");
	}

	let record: unknown;
	try {
		record = JSON.parse(execution.output.text);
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

	return {
		pageUrl: record.pageUrl,
		challenge: record.challenge,
		results,
	};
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

export async function searchDuckDuckGo(
	query: string,
	options: {
		exec: Exec;
		cwd: string;
		signal?: AbortSignal;
		runObscura?: RunObscura;
	},
): Promise<SearchPage> {
	if (options.signal?.aborted) throw cancellationError();

	const searchUrl = buildSearchUrl(query).href;
	const request: Request = {
		mode: "eval",
		script: SEARCH_EVALUATION_SCRIPT,
		url: searchUrl,
		waitUntil: "domcontentloaded",
		wait: 0,
		timeout: SEARCH_NAVIGATION_TIMEOUT_SECONDS,
	};
	const processTimeoutSeconds = calculateProcessTimeoutSeconds(request.timeout, request.wait);
	let execution: Execution;

	try {
		execution = await (options.runObscura ?? execute)(request, {
			exec: options.exec,
			cwd: options.cwd,
			signal: options.signal,
		});
	} catch (error) {
		if (options.signal?.aborted || (error instanceof ObscuraError && error.code === "cancelled")) {
			throw cancellationError();
		}
		if (!(error instanceof ObscuraError)) {
			throw new SearchError("transport", "DuckDuckGo search failed through Obscura");
		}
		if (error.code === "timeout") {
			const timeoutSeconds = error.processTimeoutSeconds ?? processTimeoutSeconds;
			throw new SearchError("timeout", `DuckDuckGo search timed out after ${timeoutSeconds} seconds`);
		}
		const failure = limitText(
			`DuckDuckGo search failed through Obscura: ${error.message}`,
			formatTruncationNotice("DuckDuckGo search failure"),
		);
		throw new SearchError("transport", failure.text);
	}

	if (options.signal?.aborted) throw cancellationError();

	const evaluation = parseEvaluation(execution);
	validateFinalHost(evaluation.pageUrl);
	if (evaluation.challenge) {
		throw new SearchError("challenge", "DuckDuckGo blocked the search with an anti-bot challenge");
	}

	return {
		searchUrl,
		results: resolveResults(evaluation.results),
		...(execution.stderr ? { stderr: execution.stderr } : {}),
	};
}
