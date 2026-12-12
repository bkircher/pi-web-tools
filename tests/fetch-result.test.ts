import assert from "node:assert/strict";
import test from "node:test";
import { Value } from "typebox/value";
import {
	createResult as createWebFetchResult,
	outputSchema as webFetchOutputSchema,
} from "../extensions/web-tools/fetch/result.ts";
import { createFetchTool } from "../extensions/web-tools/fetch/tool.ts";
import type { Exec, Request as ObscuraRequest } from "../extensions/web-tools/shared/obscura.ts";
import { scan as scanOutput } from "../extensions/web-tools/shared/output.ts";

const request: ObscuraRequest = {
	mode: "dump",
	dump: "markdown",
	selector: "main",
	url: "https://example.com/docs",
	waitUntil: "load",
	wait: 5,
	timeout: 30,
};

test("formats complete Obscura output", async () => {
	const output = await scanOutput([Buffer.from("Page content")]);
	assert.equal(output.truncated, false);
	const execution = {
		output,
		stderr: "browser warning",
	};

	const result = createWebFetchResult(request, execution, 42);

	assert.deepEqual(result.content, [{ type: "text", text: "Page content\n\n[Obscura stderr]\nbrowser warning" }]);
	assert.deepEqual(result.details, {
		url: "https://example.com/docs",
		waitUntil: "load",
		wait: 5,
		timeout: 30,
		stealth: true,
		proxy: false,
		elapsedMs: 42,
		bytes: 12,
		truncated: false,
		stderr: "browser warning",
		mode: "dump",
		dump: "markdown",
		selector: "main",
	});
});

test("includes stderr in the output byte limit", async () => {
	const output = await scanOutput([Buffer.from("Page content")]);
	assert.equal(output.truncated, false);
	const execution = {
		output,
		stderr: "a".repeat(100_000),
	};

	const result = createWebFetchResult(request, execution, 42);
	const content = result.content[0];

	assert.ok(content?.type === "text");
	assert.equal(Buffer.byteLength(content.text, "utf8"), 51_200);
	assert.match(content.text, /\[Tool output truncated: 2000-line or 50\.0KB limit reached\.\]$/u);
	assert.equal(result.details.truncated, true);
	assert.equal(Buffer.byteLength(result.details.stderr ?? "", "utf8"), 51_200);
	assert.match(result.details.stderr ?? "", /\[Obscura stderr truncated: 2000-line or 50\.0KB limit reached\.\]$/u);
});

test("includes stderr in the output line limit", async () => {
	const output = await scanOutput([Buffer.from("Page content")]);
	assert.equal(output.truncated, false);
	const execution = {
		output,
		stderr: "warning\n".repeat(3_000),
	};

	const result = createWebFetchResult(request, execution, 42);
	const content = result.content[0];

	assert.ok(content?.type === "text");
	assert.equal(content.text.split("\n").length, 2_000);
	assert.match(content.text, /\[Tool output truncated: 2000-line or 50\.0KB limit reached\.\]$/u);
	assert.equal(result.details.truncated, true);
});

test("includes the full output path after truncation", async () => {
	const output = await scanOutput([Buffer.from("alpha\nbeta\n")], { maxBytes: 100, maxLines: 1 });
	assert.equal(output.truncated, true);
	const execution = {
		output: {
			...output,
			fullOutputPath: "/retained/output.txt",
		},
	};

	const result = createWebFetchResult(request, execution, 7);

	assert.deepEqual(result.content, [
		{
			type: "text",
			text: "alpha\n\n[Output truncated: showing 1 of 2 lines (5B of 11B). Full output saved to: /retained/output.txt]",
		},
	]);
	assert.equal(result.details.truncated, true);
	assert.equal(result.details.fullOutputPath, "/retained/output.txt");
});

test("returns a UTF-8 prefix for an oversized first line", async () => {
	const output = await scanOutput([Buffer.from("ééé")], { maxBytes: 5, maxLines: 10 });
	assert.equal(output.truncated, true);
	const execution = {
		output: {
			...output,
			fullOutputPath: "/retained/output.txt",
		},
	};

	const result = createWebFetchResult(request, execution, 7);

	assert.deepEqual(result.content, [
		{
			type: "text",
			text: "éé\n\n[Output truncated: first line exceeds the 5B output limit. Showing the first 4B of 6B. Full output saved to: /retained/output.txt]",
		},
	]);
	assert.deepEqual(result.structuredContent, {
		url: "https://example.com/docs",
		mode: "dump",
		dump: "markdown",
		output: "éé",
		truncated: true,
		totalBytes: 6,
		totalLines: 1,
		fullOutputPath: "/retained/output.txt",
	});
	assert.equal(Value.Check(webFetchOutputSchema, result.structuredContent), true);
});

test("declares read-only open-world annotations and outputSchema on web_fetch", () => {
	const exec: Exec = async () => ({ stdout: "", stderr: "", code: 0, killed: false, truncated: false });
	const tool = createFetchTool({ exec });

	assert.deepEqual(tool.annotations, {
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: true,
	});
	assert.equal(tool.outputSchema, webFetchOutputSchema);
});

test("returns structuredContent without stderr mixed into output", async () => {
	const output = await scanOutput([Buffer.from("Page content")]);
	assert.equal(output.truncated, false);
	const result = createWebFetchResult(request, { output, stderr: "browser warning" }, 42);

	assert.deepEqual(result.structuredContent, {
		url: "https://example.com/docs",
		mode: "dump",
		dump: "markdown",
		output: "Page content",
		truncated: false,
		totalBytes: 12,
		totalLines: 1,
		stderr: "browser warning",
	});
	assert.equal(Value.Check(webFetchOutputSchema, result.structuredContent), true);
});

test("returns empty output string in structuredContent when page has no content", async () => {
	const output = await scanOutput([]);
	assert.equal(output.truncated, false);
	const result = createWebFetchResult(request, { output }, 5);

	assert.deepEqual(result.content, [{ type: "text", text: "No content returned." }]);
	assert.deepEqual(result.structuredContent, {
		url: "https://example.com/docs",
		mode: "dump",
		dump: "markdown",
		output: "",
		truncated: false,
		totalBytes: 0,
		totalLines: 0,
	});
	assert.equal(Value.Check(webFetchOutputSchema, result.structuredContent), true);
});

test("returns structuredContent for truncated dump and eval modes", async () => {
	const truncatedOutput = await scanOutput([Buffer.from("alpha\nbeta\n")], { maxBytes: 100, maxLines: 1 });
	assert.equal(truncatedOutput.truncated, true);
	const dumpResult = createWebFetchResult(
		request,
		{ output: { ...truncatedOutput, fullOutputPath: "/retained/output.txt" } },
		7,
	);
	assert.deepEqual(dumpResult.structuredContent, {
		url: "https://example.com/docs",
		mode: "dump",
		dump: "markdown",
		output: "alpha",
		truncated: true,
		totalBytes: 11,
		totalLines: 2,
		fullOutputPath: "/retained/output.txt",
	});
	assert.equal(Value.Check(webFetchOutputSchema, dumpResult.structuredContent), true);

	const evalOutput = await scanOutput([Buffer.from("Example Title")]);
	assert.equal(evalOutput.truncated, false);
	const evalRequest: ObscuraRequest = {
		mode: "eval",
		script: "document.title",
		url: "https://example.com/docs",
		waitUntil: "load",
		wait: 0,
		timeout: 10,
	};
	const evalResult = createWebFetchResult(evalRequest, { output: evalOutput }, 9);
	assert.deepEqual(evalResult.structuredContent, {
		url: "https://example.com/docs",
		mode: "eval",
		output: "Example Title",
		truncated: false,
		totalBytes: 13,
		totalLines: 1,
	});
	assert.equal(Value.Check(webFetchOutputSchema, evalResult.structuredContent), true);
});
