import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { Value } from "typebox/value";
import { outputSchema } from "../extensions/web-tools/search/tool.ts";
import type { ReadConfig } from "../extensions/web-tools/shared/config.ts";
import { braveConfig, httpSearchFixture } from "./http-fixtures.ts";

const setup = httpSearchFixture(braveConfig);

test("defaults to Brave and sends only the selected credentials and web search fields", async (context) => {
	const { search, fetch, exec } = setup(context, async () => Response.json({ type: "search" }));

	const result = await search({ query: "  Node  streams & backpressure  " });

	assert.equal(result.details?.provider, "brave-search");
	assert.equal(exec.mock.callCount(), 0);
	assert.equal(fetch.mock.callCount(), 1);
	const [url, init] = fetch.mock.calls[0].arguments;
	assert.equal(url, "https://api.search.brave.com/res/v1/web/search");
	assert.equal(init?.method, "POST");
	assert.equal(init?.redirect, "error");
	assert.deepEqual(init?.headers, {
		"X-Subscription-Token": "brave-sentinel",
		"Content-Type": "application/json",
		Accept: "application/json",
	});
	assert.deepEqual(JSON.parse(String(init?.body)), {
		q: "Node  streams & backpressure",
		count: 10,
		result_filter: ["web"],
		text_decorations: false,
		extra_snippets: false,
	});
});

test("maps ranked web descriptions only, without leaking raw fields or rewriting DuckDuckGo links", async (context) => {
	const { search } = setup(context, async () =>
		Response.json({
			type: "search",
			web: {
				results: [
					{
						title: " One ",
						url: "https://one.example",
						description: "First\nsnippet",
						extra_snippets: ["ignored"],
					},
					{ title: "Two", url: "https://two.example", description: null },
					{ title: "Three", url: "https://three.example", description: "  " },
					{ title: "Four", url: "https://duckduckgo.com/l/?uddg=https%3A%2F%2Ffour.example", snippet: "ignored" },
				],
			},
			news: { results: [{ title: "News", url: "https://news.example" }] },
			videos: { results: [{ title: "Video", url: "https://video.example" }] },
		}),
	);

	const result = await search();

	assert.ok(Value.Check(outputSchema, result.structuredContent));
	assert.deepEqual(result.structuredContent, {
		provider: "brave-search",
		query: "example",
		cached: false,
		results: [
			{ title: "One", url: "https://one.example/", snippet: "First snippet" },
			{ title: "Two", url: "https://two.example/" },
			{ title: "Three", url: "https://three.example/" },
			{ title: "Four", url: "https://duckduckgo.com/l/?uddg=https%3A%2F%2Ffour.example" },
		],
	});
	assert.doesNotMatch(JSON.stringify(result), /sentinel|ignored|api\.search\.brave\.com/u);
});

test("uses the requested limit and the current Brave key on each miss", async (context) => {
	let settings = braveConfig;
	const { search, fetch } = setup(
		context,
		async () => Response.json({ type: "search" }),
		async () => settings,
	);

	await search({ query: "example", limit: 1 });
	settings = '{"provider":"brave-search","providers":{"brave-search":{"apiKey":"rotated-sentinel"}}}';
	await search({ query: "example", limit: 20 });
	const hit = await search({ query: "example", limit: 20 });

	assert.equal(fetch.mock.callCount(), 2);
	const [first, second] = fetch.mock.calls;
	assert.equal(JSON.parse(String(first.arguments[1]?.body)).count, 1);
	assert.equal(JSON.parse(String(second.arguments[1]?.body)).count, 20);
	assert.equal(new Headers(second.arguments[1]?.headers).get("X-Subscription-Token"), "rotated-sentinel");
	assert.equal(hit.details?.cached, true);
	assert.doesNotMatch(JSON.stringify(hit), /sentinel/u);
});

test("reads only web-tools.json even before a cache hit, with no fallback if missing", async (context) => {
	const readConfig = context.mock.fn<ReadConfig>(async () => {
		throw Object.assign(new Error("not found"), { code: "ENOENT" });
	});
	readConfig.mock.mockImplementationOnce(async () => braveConfig);
	const { search, fetch, exec } = setup(context, async () => Response.json({ type: "search" }), readConfig);
	await search();

	const result = search();

	await assert.rejects(result, {
		code: "configuration",
		message: /web-tools\.json: .*providers\.brave-search\.apiKey/u,
	});
	const path = join(getAgentDir(), "web-tools.json");
	assert.deepEqual(
		readConfig.mock.calls.map((call) => call.arguments[0]),
		[path, path],
	);
	assert.equal(fetch.mock.callCount(), 1);
	assert.equal(exec.mock.callCount(), 0);
});

test("accepts 75 words with mixed whitespace and rejects 76 without sending a shortened query", async (context) => {
	const { search, fetch } = setup(context, async () => Response.json({ type: "search" }));
	const query = `${"word\t ".repeat(74)}last`;

	await search({ query });
	const tooLong = search({ query: `${query}\nextra` });

	await assert.rejects(tooLong, { code: "invalid-input", message: /Brave Search.*75 words/u });
	assert.equal(fetch.mock.callCount(), 1);
	assert.equal(JSON.parse(String(fetch.mock.calls[0].arguments[1]?.body)).q, query);
});

for (const [name, section] of [
	["absent web section", {}],
	["null web section", { web: null }],
	["empty result list", { web: { results: [] } }],
] as const) {
	test(`returns an empty Brave search page: ${name}`, async (context) => {
		const { search } = setup(context, async () => Response.json({ type: "search", ...section }));

		const result = await search();

		assert.deepEqual(result.content, [{ type: "text", text: "No search results found." }]);
		assert.deepEqual(result.structuredContent, {
			provider: "brave-search",
			query: "example",
			cached: false,
			results: [],
		});
	});
}

const valid = { title: "Title", url: "https://example.com/" };
for (const [name, data] of [
	["missing response type", {}],
	["wrong response type", { type: "other" }],
	["error payload", { type: "search", error: { message: "brave-sentinel" } }],
	["non-object web section", { type: "search", web: [] }],
	["missing results", { type: "search", web: {} }],
	["non-array results", { type: "search", web: { results: null } }],
	["invalid title", { type: "search", web: { results: [{ ...valid, title: 1 }] } }],
	["invalid URL field", { type: "search", web: { results: [{ ...valid, url: null }] } }],
	["invalid description", { type: "search", web: { results: [valid, { ...valid, description: false }] } }],
] as const) {
	test(`rejects a Brave response with ${name} instead of returning empty or partial results`, async (context) => {
		const { search } = setup(context, async () => Response.json(data));

		const result = search();

		await assert.rejects(result, {
			code: "invalid-response",
			message: /^Brave Search returned (an invalid response|invalid search results)$/u,
		});
	});
}
