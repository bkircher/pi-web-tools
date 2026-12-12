import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { Value } from "typebox/value";
import type { Execution } from "../extensions/web-tools/shared/obscura.ts";
import { scan as scanOutput } from "../extensions/web-tools/shared/output.ts";
import { createSearchTool, outputSchema as webSearchOutputSchema } from "../extensions/web-tools/search/tool.ts";
import type { RunObscura } from "../extensions/web-tools/search/execute.ts";

const toolContext = { cwd: "/project" } as ExtensionToolContext;

function getSearchTool(runObscura: RunObscura) {
	return createSearchTool(
		{ exec: async () => ({ stdout: "", stderr: "", code: 0, killed: false, truncated: false }) },
		{ runObscura, readConfig: async () => '{"provider":"ddg-html-search"}' },
	);
}

async function createExecution(title = "Example", href = "https://example.com/"): Promise<Execution> {
	const text = JSON.stringify({
		pageUrl: "https://html.duckduckgo.com/html/?q=example",
		challenge: false,
		results: [{ title, href }],
	});
	const output = await scanOutput([Buffer.from(text)]);
	assert.equal(output.truncated, false);
	return { output };
}

test("keeps caches separate across registrations", async () => {
	const firstExecution = await createExecution("First registration", "https://example.com/first");
	const secondExecution = await createExecution("Second registration", "https://example.com/second");
	let firstCalls = 0;
	let secondCalls = 0;
	const firstTool = getSearchTool(async () => {
		firstCalls += 1;
		return firstExecution;
	});
	const secondTool = getSearchTool(async () => {
		secondCalls += 1;
		return secondExecution;
	});
	const query = { query: "registration cache isolation query" };

	const first = await firstTool.execute("first", query, undefined, undefined, toolContext);
	const second = await secondTool.execute("second", query, undefined, undefined, toolContext);
	const firstCached = await firstTool.execute("first-cached", query, undefined, undefined, toolContext);
	const secondCached = await secondTool.execute("second-cached", query, undefined, undefined, toolContext);

	assert.equal(firstCalls, 1);
	assert.equal(secondCalls, 1);
	assert.equal(first.details?.cached, false);
	assert.equal(second.details?.cached, false);
	assert.equal(firstCached.details?.cached, true);
	assert.equal(secondCached.details?.cached, true);
	assert.equal(first.details?.results[0]?.title, "First registration");
	assert.equal(second.details?.results[0]?.title, "Second registration");
	assert.equal(firstCached.details?.results[0]?.title, "First registration");
	assert.equal(secondCached.details?.results[0]?.title, "Second registration");
});

test("rejects cached responses when cancelled", async () => {
	const execution = await createExecution();
	let calls = 0;
	const tool = getSearchTool(async () => {
		calls += 1;
		return execution;
	});
	const query = { query: "cancelled cached query" };
	await tool.execute("initial", query, undefined, undefined, toolContext);
	const controller = new AbortController();
	controller.abort();

	const result = tool.execute("cached", query, controller.signal, undefined, toolContext);

	await assert.rejects(result, { message: "Operation aborted" });
	assert.equal(calls, 1);
});

test("serializes and spaces searches across registrations", async (context) => {
	const execution = await createExecution();
	context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
	const { promise: firstStarted, resolve: markFirstStarted } = Promise.withResolvers<void>();
	const { promise: firstExecution, resolve: completeFirst } = Promise.withResolvers<Execution>();
	let firstCalls = 0;
	let secondCalls = 0;
	const firstTool = getSearchTool(async () => {
		firstCalls += 1;
		markFirstStarted();
		return firstExecution;
	});
	const secondTool = getSearchTool(async () => {
		secondCalls += 1;
		return execution;
	});
	const query = { query: "parallel registration query" };

	const firstResult = firstTool.execute("first", query, undefined, undefined, toolContext);
	const secondResult = secondTool.execute("second", query, undefined, undefined, toolContext);
	await firstStarted;

	assert.equal(firstCalls, 1);
	assert.equal(secondCalls, 0);
	completeFirst(execution);
	await firstResult;
	await Promise.resolve();
	context.mock.timers.tick(999);
	await Promise.resolve();
	assert.equal(secondCalls, 0);
	context.mock.timers.tick(1);
	await secondResult;
	assert.equal(secondCalls, 1);
});

test("cancels queued searches without waiting", async () => {
	const execution = await createExecution();
	const { promise: firstStarted, resolve: markFirstStarted } = Promise.withResolvers<void>();
	const { promise: firstExecution, resolve: completeFirst } = Promise.withResolvers<Execution>();
	let secondCalls = 0;
	const firstTool = getSearchTool(async () => {
		markFirstStarted();
		return firstExecution;
	});
	const secondTool = getSearchTool(async () => {
		secondCalls += 1;
		return execution;
	});
	const controller = new AbortController();
	let cancellation: unknown;

	const firstResult = firstTool.execute(
		"first",
		{ query: "active search before queued cancellation" },
		undefined,
		undefined,
		toolContext,
	);
	const secondResult = secondTool.execute(
		"second",
		{ query: "queued cancellation query" },
		controller.signal,
		undefined,
		toolContext,
	);
	void secondResult.catch((error: unknown) => {
		cancellation = error;
	});
	await firstStarted;
	controller.abort();
	await new Promise<void>((resolve) => setImmediate(resolve));
	const cancellationBeforeFirstCompleted = cancellation;
	completeFirst(execution);
	await firstResult;
	await assert.rejects(secondResult, { message: "Operation aborted" });
	await new Promise<void>((resolve) => setImmediate(resolve));

	assert.ok(cancellationBeforeFirstCompleted instanceof Error);
	assert.equal(cancellationBeforeFirstCompleted.message, "Operation aborted");
	assert.equal(secondCalls, 0);
});

test("cancels searches during the queue delay", async (context) => {
	const execution = await createExecution();
	context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
	const { promise: firstStarted, resolve: markFirstStarted } = Promise.withResolvers<void>();
	const { promise: firstExecution, resolve: completeFirst } = Promise.withResolvers<Execution>();
	let secondCalls = 0;
	let thirdCalls = 0;
	const firstTool = getSearchTool(async () => {
		markFirstStarted();
		return firstExecution;
	});
	const secondTool = getSearchTool(async () => {
		secondCalls += 1;
		return execution;
	});
	const thirdTool = getSearchTool(async () => {
		thirdCalls += 1;
		return execution;
	});
	const controller = new AbortController();
	let cancellation: unknown;

	const firstResult = firstTool.execute(
		"first",
		{ query: "active search before interval cancellation" },
		undefined,
		undefined,
		toolContext,
	);
	await firstStarted;
	const secondResult = secondTool.execute(
		"second",
		{ query: "cancelled interval query" },
		controller.signal,
		undefined,
		toolContext,
	);
	void secondResult.catch((error: unknown) => {
		cancellation = error;
	});
	completeFirst(execution);
	await firstResult;
	await new Promise<void>((resolve) => setImmediate(resolve));
	controller.abort();
	await new Promise<void>((resolve) => setImmediate(resolve));
	const cancellationDuringDelay = cancellation;
	context.mock.timers.setTime(2000);
	const thirdResult = thirdTool.execute(
		"third",
		{ query: "search after interval cancellation" },
		undefined,
		undefined,
		toolContext,
	);
	await new Promise<void>((resolve) => setImmediate(resolve));
	const thirdCallsBeforeTimerAdvance = thirdCalls;
	context.mock.timers.tick(1000);
	await assert.rejects(secondResult, { message: "Operation aborted" });
	await thirdResult;

	assert.ok(cancellationDuringDelay instanceof Error);
	assert.equal(cancellationDuringDelay.message, "Operation aborted");
	assert.equal(secondCalls, 0);
	assert.equal(thirdCallsBeforeTimerAdvance, 1);
});

test("continues queued searches after a failure", async (context) => {
	const execution = await createExecution();
	context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 4000 });
	let secondCalls = 0;
	const firstTool = getSearchTool(async () => {
		throw new Error("planned queue failure");
	});
	const secondTool = getSearchTool(async () => {
		secondCalls += 1;
		return execution;
	});

	const firstResult = firstTool.execute("first", { query: "failed queue query" }, undefined, undefined, toolContext);
	const secondResult = secondTool.execute(
		"second",
		{ query: "query after queue failure" },
		undefined,
		undefined,
		toolContext,
	);
	await assert.rejects(firstResult, {
		message: "DuckDuckGo search failed through Obscura",
	});
	await Promise.resolve();
	context.mock.timers.tick(999);
	await Promise.resolve();
	assert.equal(secondCalls, 0);
	context.mock.timers.tick(1);
	await secondResult;

	assert.equal(secondCalls, 1);
});

test("reuses cached results for queued searches", async (context) => {
	const execution = await createExecution();
	context.mock.timers.enable({ apis: ["Date"], now: 2000 });
	const { promise: firstExecution, resolve: completeFirst } = Promise.withResolvers<Execution>();
	let calls = 0;
	const runObscura: RunObscura = async () => {
		calls += 1;
		return firstExecution;
	};
	const tool = getSearchTool(runObscura);

	const firstResult = tool.execute("first", { query: "queued cache reuse query" }, undefined, undefined, toolContext);
	const secondResult = tool.execute(
		"second",
		{ query: "queued cache reuse query" },
		undefined,
		undefined,
		toolContext,
	);
	await Promise.resolve();
	completeFirst(execution);
	const first = await firstResult;
	const second = await secondResult;

	assert.equal(calls, 1);
	assert.equal(first.details?.cached, false);
	assert.equal(second.details?.cached, true);
	assert.deepEqual(first.structuredContent, {
		provider: "ddg-html-search",
		query: "queued cache reuse query",
		searchUrl: "https://html.duckduckgo.com/html/?q=queued+cache+reuse+query&kl=wt-wt&kp=-1",
		cached: false,
		results: [{ title: "Example", url: "https://example.com/" }],
	});
	assert.deepEqual(second.structuredContent, {
		provider: "ddg-html-search",
		query: "queued cache reuse query",
		searchUrl: "https://html.duckduckgo.com/html/?q=queued+cache+reuse+query&kl=wt-wt&kp=-1",
		cached: true,
		results: [{ title: "Example", url: "https://example.com/" }],
	});
	assert.equal(Value.Check(webSearchOutputSchema, first.structuredContent), true);
	assert.equal(Value.Check(webSearchOutputSchema, second.structuredContent), true);
});

test("declares annotations and structuredContent for web_search results and empty results", async () => {
	const tool = getSearchTool(async (_request) => {
		const payload = JSON.stringify({
			pageUrl: "https://html.duckduckgo.com/html/?q=structured",
			challenge: false,
			results: [
				{ title: "One", href: "https://example.com/1", snippet: "First snippet" },
				{ title: "Two", href: "https://example.com/2" },
			],
		});
		const output = await scanOutput([Buffer.from(payload)]);
		assert.equal(output.truncated, false);
		return { output, stderr: "browser notice" };
	});

	assert.deepEqual(tool.annotations, {
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: true,
	});
	assert.equal(tool.outputSchema, webSearchOutputSchema);

	const limited = await tool.execute("limited", { query: "structured", limit: 1 }, undefined, undefined, toolContext);
	assert.deepEqual(limited.structuredContent, {
		provider: "ddg-html-search",
		query: "structured",
		searchUrl: "https://html.duckduckgo.com/html/?q=structured&kl=wt-wt&kp=-1",
		cached: false,
		results: [{ title: "One", url: "https://example.com/1", snippet: "First snippet" }],
		stderr: "browser notice",
	});
	assert.equal(Value.Check(webSearchOutputSchema, limited.structuredContent), true);

	const emptyTool = getSearchTool(async () => {
		const payload = JSON.stringify({
			pageUrl: "https://html.duckduckgo.com/html/?q=empty",
			challenge: false,
			results: [],
		});
		const output = await scanOutput([Buffer.from(payload)]);
		assert.equal(output.truncated, false);
		return { output };
	});
	const empty = await emptyTool.execute("empty", { query: "empty" }, undefined, undefined, toolContext);
	assert.deepEqual(empty.content, [{ type: "text", text: "No search results found." }]);
	assert.deepEqual(empty.structuredContent, {
		provider: "ddg-html-search",
		query: "empty",
		searchUrl: "https://html.duckduckgo.com/html/?q=empty&kl=wt-wt&kp=-1",
		cached: false,
		results: [],
	});
	assert.equal(Value.Check(webSearchOutputSchema, empty.structuredContent), true);
});
