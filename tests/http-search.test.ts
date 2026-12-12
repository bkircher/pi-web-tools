import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { braveConfig, httpSearchFixture, perplexityConfig } from "./http-fixtures.ts";

function pendingBody(context: TestContext) {
	const reading = Promise.withResolvers<void>();
	const cancel = context.mock.fn();
	const stream = new ReadableStream({ pull: () => reading.resolve(), cancel }, { highWaterMark: 0 });
	return { stream, cancel, reading: reading.promise };
}

for (const [name, config] of [
	["Brave Search", braveConfig],
	["Perplexity Fast Search", perplexityConfig],
] as const) {
	const setup = httpSearchFixture(config);

	for (const [status, hint] of [
		[302, "unexpected HTTP status"],
		[400, "request rejected"],
		[401, "check credentials or access"],
		[402, "check account balance"],
		[429, "rate limited; retry after 30 seconds"],
		[503, "service unavailable"],
	] as const) {
		test(`reports ${name} HTTP ${status} without disclosing the response, retrying or falling back`, async (context) => {
			const { search, fetch, exec } = setup(
				context,
				async () =>
					new Response("brave-sentinel perplexity-sentinel", { status, headers: { "Retry-After": "30" } }),
			);

			const result = search();

			await assert.rejects(result, { code: "http", message: `${name} returned HTTP ${status}: ${hint}` });
			assert.equal(fetch.mock.callCount(), 1);
			assert.equal(exec.mock.callCount(), 0);
		});
	}

	test(`does not expose credentials in a ${name} transport error`, async (context) => {
		const { search } = setup(context, async () => {
			throw new TypeError("fetch failed: brave-sentinel perplexity-sentinel");
		});

		const result = search();

		await assert.rejects(result, { code: "transport", message: `${name} network request failed` });
	});

	test(`rejects malformed ${name} JSON without showing the body`, async (context) => {
		const { search } = setup(context, async () => new Response("{brave-sentinel perplexity-sentinel"));

		const result = search();

		await assert.rejects(result, { code: "invalid-response", message: `${name} returned malformed JSON` });
	});

	test(`cancels a ${name} response exceeding 1 MiB even with a small Content-Length`, async (context) => {
		const cancel = context.mock.fn();
		const stream = new ReadableStream({
			start(controller) {
				controller.enqueue(new Uint8Array(1024 * 1024));
				controller.enqueue(new Uint8Array(1));
			},
			cancel,
		});
		const { search } = setup(context, async () => new Response(stream, { headers: { "Content-Length": "1" } }));

		const result = search();

		await assert.rejects(result, { code: "invalid-response", message: `${name} response exceeded 1 MiB` });
		assert.equal(cancel.mock.callCount(), 1);
		assert.equal(stream.locked, false);
	});

	test(`aborts ${name} before headers without waiting for a late network failure`, async (context) => {
		const caller = new AbortController();
		const started = Promise.withResolvers<void>();
		const pending = Promise.withResolvers<Response>();
		const { search, fetch } = setup(context, async () => {
			started.resolve();
			return pending.promise;
		});

		const result = search({ query: "example" }, caller.signal);
		await started.promise;
		caller.abort("private reason");

		await assert.rejects(result, { code: "cancelled", message: "Operation aborted" });
		assert.equal(fetch.mock.calls[0].arguments[1]?.signal?.aborted, true);
		pending.reject(new Error("late failure"));
	});

	test(`cancelling ${name} during a body read stops the stream`, async (context) => {
		const caller = new AbortController();
		const { stream, cancel, reading } = pendingBody(context);
		const { search } = setup(context, async () => new Response(stream));

		const result = search({ query: "example" }, caller.signal);
		await reading;
		caller.abort("private reason");

		await assert.rejects(result, { code: "cancelled", message: "Operation aborted" });
		assert.equal(cancel.mock.callCount(), 1);
		assert.equal(stream.locked, false);
	});

	test(`the 15-second ${name} deadline covers body consumption`, async (context) => {
		const { stream, cancel, reading } = pendingBody(context);
		const { search, timeout, deadline } = setup(context, async () => new Response(stream));

		const result = search();
		await reading;
		timeout.abort();

		await assert.rejects(result, { code: "timeout", message: `${name} timed out after 15 seconds` });
		assert.deepEqual(deadline.mock.calls[0].arguments, [15_000]);
		assert.equal(cancel.mock.callCount(), 1);
		assert.equal(stream.locked, false);
	});
}
