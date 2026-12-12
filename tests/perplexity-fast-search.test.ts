import assert from "node:assert/strict";
import test from "node:test";
import { Value } from "typebox/value";
import { outputSchema } from "../extensions/web-tools/search/tool.ts";
import { braveConfig, httpSearchFixture, perplexityConfig } from "./http-fixtures.ts";

const setup = httpSearchFixture(perplexityConfig);

test("requests Perplexity Fast Search with one query, short snippets and only the selected key", async (context) => {
	const { search, fetch, exec } = setup(context, async () => Response.json({ results: [] }));

	const result = await search({ query: "  Node  streams & 背圧  " });

	assert.equal(result.details?.provider, "perplexity-fast-search");
	assert.equal(exec.mock.callCount(), 0);
	assert.equal(fetch.mock.callCount(), 1);
	const [url, init] = fetch.mock.calls[0].arguments;
	assert.equal(url, "https://api.perplexity.ai/search");
	assert.equal(init?.method, "POST");
	assert.equal(init?.redirect, "error");
	assert.deepEqual(init?.headers, {
		Authorization: "Bearer perplexity-sentinel",
		"Content-Type": "application/json",
		Accept: "application/json",
	});
	assert.deepEqual(JSON.parse(String(init?.body)), {
		query: "Node  streams & 背圧",
		search_type: "fast",
		max_results: 10,
		max_tokens_per_page: 128,
	});
});

test("maps ranked Perplexity snippets without exposing API metadata or credentials", async (context) => {
	const { search } = setup(context, async () =>
		Response.json({
			id: "request-id",
			results: [
				{
					title: "  Release notes ",
					url: "https://one.example",
					snippet: "Version 1.0\nWhat's new",
					date: "2026-01-01",
					last_updated: "2026-01-02",
				},
				{ title: "Two", url: "https://two.example", snippet: null },
				{ title: "Three", url: "https://three.example", snippet: "   " },
				{ title: "Four", url: "https://four.example", description: "ignored" },
			],
		}),
	);

	const result = await search();

	assert.ok(Value.Check(outputSchema, result.structuredContent));
	assert.deepEqual(result.structuredContent, {
		provider: "perplexity-fast-search",
		query: "example",
		cached: false,
		results: [
			{ title: "Release notes", url: "https://one.example/", snippet: "Version 1.0 What's new" },
			{ title: "Two", url: "https://two.example/" },
			{ title: "Three", url: "https://three.example/" },
			{ title: "Four", url: "https://four.example/" },
		],
	});
	assert.doesNotMatch(JSON.stringify(result), /sentinel|request-id|2026-01|ignored|api\.perplexity\.ai/u);
});

test("uses the requested Perplexity limit and caches successful empty results by limit", async (context) => {
	const { search, fetch } = setup(context, async () => Response.json({ results: [] }));

	await search({ query: "example", limit: 1 });
	await search({ query: "example", limit: 20 });
	const hit = await search({ query: "example", limit: 20 });

	assert.equal(fetch.mock.callCount(), 2);
	const [first, second] = fetch.mock.calls;
	assert.equal(JSON.parse(String(first.arguments[1]?.body)).max_results, 1);
	assert.equal(JSON.parse(String(second.arguments[1]?.body)).max_results, 20);
	assert.deepEqual(hit.content, [{ type: "text", text: "No search results found." }]);
	assert.deepEqual(hit.structuredContent, {
		provider: "perplexity-fast-search",
		query: "example",
		cached: true,
		results: [],
	});
});

test("switching from Brave to Perplexity isolates credentials and cached results", async (context) => {
	let settings = braveConfig;
	const { search, fetch } = setup(
		context,
		async () => Response.json({ results: [{ title: "Fast", url: "https://fast.example/" }] }),
		async () => settings,
	);
	fetch.mock.mockImplementationOnce(async () => Response.json({ type: "search" }));

	await search();
	settings = perplexityConfig;
	const result = await search();

	assert.equal(fetch.mock.callCount(), 2);
	const [brave, perplexity] = fetch.mock.calls;
	assert.doesNotMatch(JSON.stringify(brave.arguments), /perplexity-sentinel/u);
	assert.doesNotMatch(JSON.stringify(perplexity.arguments), /brave-sentinel/u);
	assert.equal(result.details?.cached, false);
	assert.deepEqual(result.details?.results, [{ title: "Fast", url: "https://fast.example/" }]);
});

test("a missing Perplexity key fails without using a configured Brave key or Obscura", async (context) => {
	const { search, fetch, exec } = setup(
		context,
		async () => assert.fail("Unexpected HTTP request"),
		async () => '{"provider":"perplexity-fast-search","providers":{"brave-search":{"apiKey":"brave-sentinel"}}}',
	);

	const result = search();

	await assert.rejects(result, {
		code: "configuration",
		message: /web-tools\.json: .*providers\.perplexity-fast-search\.apiKey/u,
	});
	assert.equal(fetch.mock.callCount(), 0);
	assert.equal(exec.mock.callCount(), 0);
});

const valid = { title: "Title", url: "https://example.com/" };
for (const [name, data] of [
	["missing top-level results", { web: { results: [valid] } }],
	["null results", { results: null }],
	["non-array results", { results: {} }],
	["error payload", { error: { message: "perplexity-sentinel" }, results: [] }],
	["invalid title", { results: [{ ...valid, title: null }] }],
	["invalid URL field", { results: [{ ...valid, url: 123 }] }],
	["invalid snippet", { results: [valid, { ...valid, snippet: false }] }],
] as const) {
	test(`rejects a Perplexity response with ${name} instead of returning empty or partial results`, async (context) => {
		const { search } = setup(context, async () => Response.json(data));

		const result = search();

		await assert.rejects(result, {
			code: "invalid-response",
			message: /^Perplexity Fast Search returned (an invalid response|invalid search results)$/u,
		});
	});
}
