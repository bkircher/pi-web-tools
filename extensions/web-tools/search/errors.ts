type SearchErrorCode =
	| "invalid-input"
	| "configuration"
	| "cancelled"
	| "timeout"
	| "challenge"
	| "http"
	| "transport"
	| "invalid-response";

/** Only use messages that are safe to show in Pi and persist in a session. */
export class SearchError extends Error {
	constructor(
		public readonly code: SearchErrorCode,
		message: string,
	) {
		super(message);
		this.name = "SearchError";
	}
}

export function cancellationError(): SearchError {
	return new SearchError("cancelled", "Operation aborted");
}

export function throwIfAborted(signal: AbortSignal): void {
	if (signal.aborted) throw cancellationError();
}

/** Stop waiting immediately, but keep observing the operation if it settles later. */
export async function waitFor<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
	const { promise: cancellation, reject } = Promise.withResolvers<never>();
	const onAbort = () => reject(cancellationError());
	signal.addEventListener("abort", onAbort, { once: true });
	if (signal.aborted) onAbort();

	try {
		return await Promise.race([cancellation, operation]);
	} finally {
		signal.removeEventListener("abort", onAbort);
	}
}
