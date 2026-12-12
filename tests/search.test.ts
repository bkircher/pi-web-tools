import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { createSearchTool } from "../extensions/web-tools/search/tool.ts";
import { ObscuraError, type Exec } from "../extensions/web-tools/shared/obscura.ts";
import type { RunObscura } from "../extensions/web-tools/search/providers/ddg-html-search/index.ts";
import { scan as scanOutput } from "../extensions/web-tools/shared/output.ts";
import { createExecution, searchPage } from "./ddg-fixtures.ts";

const validEvaluation = {
	pageUrl: "https://html.duckduckgo.com/html/?q=example",
	challenge: false,
	results: [{ title: "Example", href: "https://example.com/", snippet: "Example page" }],
};

async function createTextExecution(text: string) {
	const output = await scanOutput([Buffer.from(text)]);
	assert.equal(output.truncated, false);
	return { output };
}

test("runs a fixed evaluation through Obscura and returns normalized search results", async (context) => {
	const exec = context.mock.fn<Exec>(async () => assert.fail("Unexpected subprocess"));
	const signal = new AbortController().signal;
	const execution = await createExecution(
		{
			pageUrl: "https://html.duckduckgo.com/html/?q=fixed-evaluation-test",
			challenge: false,
			results: [
				{
					title: "  Example \n Docs ",
					href: "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs",
					snippet: " Read\tmore ",
				},
				{ title: "Duplicate", href: "https://example.com/docs" },
				{ title: "Unsafe", href: "javascript:alert(1)" },
			],
		},
		"browser warning",
	);
	const runObscura = context.mock.fn<RunObscura>(async () => execution);

	const response = await searchPage(runObscura, { query: "fixed evaluation test", exec, signal });

	assert.deepEqual(response, {
		searchUrl: "https://html.duckduckgo.com/html/?q=fixed+evaluation+test&kl=wt-wt&kp=-1",
		results: [{ title: "Example Docs", url: "https://example.com/docs", snippet: "Read more" }],
		stderr: "browser warning",
	});
	assert.equal(runObscura.mock.callCount(), 1);
	const [capturedRequest, capturedOptions] = runObscura.mock.calls[0].arguments;
	assert.equal(capturedRequest.mode, "eval");
	assert.equal(capturedRequest.url, "https://html.duckduckgo.com/html/?q=fixed+evaluation+test&kl=wt-wt&kp=-1");
	assert.equal(capturedRequest.waitUntil, "domcontentloaded");
	assert.equal(capturedRequest.wait, 0);
	assert.equal(capturedRequest.timeout, 10);
	assert.equal(capturedRequest.script.includes("fixed evaluation test"), false);
	assert.equal(capturedOptions.cwd, "/project");
	assert.equal(capturedOptions.exec, exec);
	assert.equal(capturedOptions.signal, signal);
});

test("limits search stderr", async () => {
	const execution = await createExecution(validEvaluation, "a".repeat(100_000));
	const runObscura: RunObscura = async () => execution;

	const response = await searchPage(runObscura);

	const { stderr } = response;
	assert.equal(Buffer.byteLength(stderr ?? "", "utf8"), 51_200);
	assert.match(stderr ?? "", /\[Search diagnostic truncated: 2000-line or 50\.0KB limit reached\.\]$/u);
});

test("reports a DuckDuckGo challenge without retrying or falling back to Brave", async (context) => {
	context.mock.timers.enable({ apis: ["Date"] });
	const execution = await createExecution({ ...validEvaluation, challenge: true });
	const runObscura = context.mock.fn<RunObscura>(async () => execution);
	const exec = context.mock.fn<Exec>(async () => assert.fail("Unexpected subprocess"));
	const fetch = context.mock.fn(async () => assert.fail("Unexpected HTTP request"));
	const tool = createSearchTool(
		{ exec },
		{
			runObscura,
			fetch,
			readConfig: async () =>
				'{"provider":"ddg-html-search","providers":{"brave-search":{"apiKey":"brave-sentinel"}}}',
		},
	);
	const ctx = { cwd: "/project" } as ExtensionToolContext;

	const result = tool.execute("search", { query: "example" }, undefined, undefined, ctx);

	await assert.rejects(result, {
		code: "challenge",
		message: "DuckDuckGo blocked the search with an anti-bot challenge",
	});
	assert.equal(runObscura.mock.callCount(), 1);
	assert.equal(exec.mock.callCount(), 0);
	assert.equal(fetch.mock.callCount(), 0);
});

test("rejects malformed Obscura output", async () => {
	const execution = await createTextExecution("not JSON");
	const runObscura: RunObscura = async () => execution;

	const result = searchPage(runObscura);

	await assert.rejects(result, {
		code: "invalid-response",
		message: "DuckDuckGo search failed through Obscura: Obscura returned invalid JSON",
	});
});

test("rejects truncated Obscura output", async () => {
	const scan = await scanOutput([Buffer.from(JSON.stringify(validEvaluation))], { maxBytes: 10 });
	assert.equal(scan.truncated, true);
	const execution = {
		output: { ...scan, fullOutputPath: "/retained/output.txt" },
	};
	const runObscura: RunObscura = async () => execution;

	const result = searchPage(runObscura);

	await assert.rejects(result, {
		code: "invalid-response",
		message: "DuckDuckGo search failed through Obscura: Obscura returned truncated evaluation output",
	});
});

test("rejects an unexpected final host", async () => {
	const execution = await createExecution({ ...validEvaluation, pageUrl: "https://evil.example/search" });
	const runObscura: RunObscura = async () => execution;

	const result = searchPage(runObscura);

	await assert.rejects(result, {
		code: "invalid-response",
		message: "DuckDuckGo search failed through Obscura: Obscura returned an unexpected final host: evil.example",
	});
});

test("rejects invalid search result fields", async () => {
	const execution = await createExecution({
		...validEvaluation,
		results: [{ title: "Example", href: 42 }],
	});
	const runObscura: RunObscura = async () => execution;

	const result = searchPage(runObscura);

	await assert.rejects(result, {
		code: "invalid-response",
		message: "DuckDuckGo search failed through Obscura: Obscura returned invalid search result fields",
	});
});

test("reports search process timeouts", async () => {
	const runObscura: RunObscura = async () => {
		throw new ObscuraError("timeout", "obscura fetch timed out");
	};

	const result = searchPage(runObscura);

	await assert.rejects(result, { code: "timeout", message: "DuckDuckGo search timed out after 20 seconds" });
});

test("does not infer timeouts from error text", async () => {
	const runObscura: RunObscura = async () => {
		throw new ObscuraError("command-failed", "obscura fetch failed with exit code 2: invalid timeout argument");
	};

	const result = searchPage(runObscura);

	await assert.rejects(result, {
		code: "transport",
		message:
			"DuckDuckGo search failed through Obscura: obscura fetch failed with exit code 2: invalid timeout argument",
	});
});

test("limits search failure diagnostics", async () => {
	const runObscura: RunObscura = async () => {
		throw new ObscuraError("command-failed", "a".repeat(100_000));
	};

	const result = searchPage(runObscura);

	await assert.rejects(result, (error) => {
		assert.ok(error instanceof Error);
		assert.equal(Buffer.byteLength(error.message, "utf8"), 51_200);
		assert.match(error.message, /\[DuckDuckGo search failure truncated: 2000-line or 50\.0KB limit reached\.\]$/u);
		return true;
	});
});

test("reports search cancellation", async () => {
	const controller = new AbortController();
	const runObscura: RunObscura = async () => {
		controller.abort();
		throw new DOMException("The operation was aborted", "AbortError");
	};

	const result = searchPage(runObscura, { signal: controller.signal });

	await assert.rejects(result, { code: "cancelled", message: "Operation aborted" });
});

test("reports cancellation from Obscura without exposing its reason", async () => {
	const runObscura: RunObscura = async () => {
		throw new ObscuraError("cancelled", "private reason");
	};

	const result = searchPage(runObscura);

	await assert.rejects(result, { code: "cancelled", message: "Operation aborted" });
});

test("reports command failures", async () => {
	let calls = 0;
	const runObscura: RunObscura = async () => {
		calls += 1;
		throw new ObscuraError("command-failed", "obscura fetch failed with exit code 2: navigation failed");
	};

	const result = searchPage(runObscura);

	await assert.rejects(result, {
		message: "DuckDuckGo search failed through Obscura: obscura fetch failed with exit code 2: navigation failed",
	});
	assert.equal(calls, 1);
});
