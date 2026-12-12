import { SearchError, throwIfAborted, waitFor } from "../errors.js";
import { isRecord, type SearchResult } from "../types.js";

const DEADLINE_MS = 15_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;

export interface HttpOptions {
	fetch?: typeof globalThis.fetch;
	deadline?: (ms: number) => AbortSignal;
}

export type HttpClient = ReturnType<typeof createHttpClient>;

interface SearchRequest {
	readonly name: string;
	readonly url: `https://${string}`;
	readonly headers: Record<string, string>;
	readonly body: Record<string, unknown>;
	readonly signal: AbortSignal;
}

function statusHint(response: Response): string {
	switch (response.status) {
		case 400:
		case 422:
			return "request rejected";
		case 401:
		case 403:
			return "check credentials or access";
		case 402:
			return "check account balance";
		case 429: {
			const seconds = response.headers.get("Retry-After");
			return seconds && /^\d{1,10}$/u.test(seconds)
				? `rate limited; retry after ${seconds} seconds`
				: "rate limited";
		}
		default:
			return response.status >= 500 ? "service unavailable" : "unexpected HTTP status";
	}
}

async function readJson(name: string, response: Response, signal: AbortSignal): Promise<Record<string, unknown>> {
	if (signal.aborted || response.status !== 200) {
		void response.body?.cancel().catch(() => {});
		throwIfAborted(signal);
		throw new SearchError("http", `${name} returned HTTP ${response.status}: ${statusHint(response)}`);
	}

	const malformed = () => new SearchError("invalid-response", `${name} returned malformed JSON`);
	if (!response.body) throw malformed();
	const reader = response.body.getReader();
	const cancel = () => {
		void reader.cancel().catch(() => {});
	};
	signal.addEventListener("abort", cancel, { once: true });
	const buffer = new Uint8Array(MAX_RESPONSE_BYTES);
	let bytes = 0;
	try {
		while (true) {
			const { value, done } = await reader.read();
			throwIfAborted(signal);
			if (done) break;
			// Fetch decodes content encodings. Content-Length may be smaller or absent.
			if (bytes + value.byteLength > MAX_RESPONSE_BYTES) {
				cancel();
				throw new SearchError("invalid-response", `${name} response exceeded 1 MiB`);
			}
			buffer.set(value, bytes);
			bytes += value.byteLength;
		}
	} finally {
		signal.removeEventListener("abort", cancel);
		reader.releaseLock();
	}

	let data: unknown;
	try {
		const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytes));
		data = JSON.parse(text);
	} catch {
		throw malformed();
	}
	if (!isRecord(data) || data.type === "error" || "error" in data || "errors" in data) {
		throw new SearchError("invalid-response", `${name} returned an invalid response`);
	}
	return data;
}

/** Adapters select the ranked array and the field used for short excerpts. */
export function readResults(name: string, rows: unknown, snippetField: string): SearchResult[] {
	const invalid = () => new SearchError("invalid-response", `${name} returned invalid search results`);
	if (!Array.isArray(rows)) throw invalid();
	return rows.map((row: unknown) => {
		if (!isRecord(row) || typeof row.title !== "string" || typeof row.url !== "string") throw invalid();
		const snippet = row[snippetField];
		if (snippet !== undefined && snippet !== null && typeof snippet !== "string") throw invalid();
		return { title: row.title, url: row.url, ...(snippet?.trim() ? { snippet } : {}) };
	});
}

/** Bind once at registration. Adapters supply a fixed endpoint and only their own request fields. */
export function createHttpClient({ fetch = globalThis.fetch, deadline = AbortSignal.timeout }: HttpOptions = {}) {
	return async function postJson({
		name,
		url,
		headers,
		body,
		signal,
	}: SearchRequest): Promise<Record<string, unknown>> {
		throwIfAborted(signal);
		const timeout = deadline(DEADLINE_MS);
		const combined = AbortSignal.any([signal, timeout]);
		try {
			throwIfAborted(combined);
			const operation = fetch(url, {
				method: "POST",
				headers,
				body: JSON.stringify(body),
				redirect: "error",
				signal: combined,
			}).then((response) => readJson(name, response, combined));
			const data = await waitFor(operation, combined);
			throwIfAborted(combined);
			return data;
		} catch (error) {
			throwIfAborted(signal);
			if (timeout.aborted) {
				throw new SearchError("timeout", `${name} timed out after ${DEADLINE_MS / 1000} seconds`);
			}
			if (error instanceof SearchError) throw error;
			throw new SearchError("transport", `${name} network request failed`);
		}
	};
}
