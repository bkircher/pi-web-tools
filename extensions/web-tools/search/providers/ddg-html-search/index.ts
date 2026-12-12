import {
	calculateProcessTimeoutSeconds,
	execute,
	ObscuraError,
	type Exec,
	type Execution,
	type Request,
} from "../../../shared/obscura.js";
import { formatTruncationNotice, limitText } from "../../../shared/output.js";
import { cancellationError, SearchError, throwIfAborted } from "../../errors.js";
import { MAX_RESULTS } from "../../parameters.js";
import { createScheduler, type SearchPolicy } from "../../runner.js";
import type { SearchProvider } from "../../types.js";
import { readEvaluation, SEARCH_EVALUATION_SCRIPT } from "./evaluation.js";
import { buildSearchUrl } from "./urls.js";

export type RunObscura = typeof execute;

export const ddg = { id: "ddg-html-search", name: "DuckDuckGo" } as const;

export const ddgPolicy: SearchPolicy = {
	fixedLimit: MAX_RESULTS,
	normalizeQuery: (query) => query.replace(/\s+/gu, " ").toLowerCase(),
	// All registrations share one queue, but each keeps its own cache.
	schedule: createScheduler({ intervalMs: 1000 }),
};

function searchFailure(error: unknown, request: Request): SearchError {
	if (!(error instanceof ObscuraError)) {
		return new SearchError("transport", "DuckDuckGo search failed through Obscura");
	}
	if (error.code === "cancelled") return cancellationError();
	if (error.code === "timeout") {
		const seconds = error.processTimeoutSeconds ?? calculateProcessTimeoutSeconds(request.timeout, request.wait);
		return new SearchError("timeout", `DuckDuckGo search timed out after ${seconds} seconds`);
	}
	const failure = limitText(
		`DuckDuckGo search failed through Obscura: ${error.message}`,
		formatTruncationNotice("DuckDuckGo search failure"),
	);
	return new SearchError("transport", failure.text);
}

export function createDdgHtmlSearch(exec: Exec, runObscura: RunObscura = execute): SearchProvider {
	return {
		...ddg,
		async search(query, { cwd, signal }) {
			throwIfAborted(signal);
			const searchUrl = buildSearchUrl(query).href;
			const request: Request = {
				mode: "eval",
				script: SEARCH_EVALUATION_SCRIPT,
				url: searchUrl,
				waitUntil: "domcontentloaded",
				wait: 0,
				timeout: 10,
			};

			let execution: Execution;
			try {
				execution = await runObscura(request, { exec, cwd, signal });
			} catch (error) {
				throwIfAborted(signal);
				throw searchFailure(error, request);
			}

			throwIfAborted(signal);
			return {
				searchUrl,
				results: readEvaluation(execution.output),
				...(execution.stderr ? { stderr: execution.stderr } : {}),
			};
		},
	};
}
