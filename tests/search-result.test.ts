import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_MAX_BYTES } from "@earendil-works/pi-coding-agent";
import { createSearchResult } from "../extensions/web-tools/search/results.ts";

const metadata = { provider: "brave-search", query: "example", limit: 3, cached: false, elapsedMs: 0 };
const notice = "[Search results truncated: 2000-line or 50.0KB limit reached.]";

test("keeps later search results in rank order when the first row cannot fit in serialized details", () => {
	const page = {
		results: [
			// The escaped title takes 51,100 bytes, leaving too little room for metadata.
			{ title: '"'.repeat(25_550), url: "https://example.com/1" },
			{ title: "Two", url: "https://example.com/2", snippet: "Second snippet" },
			{ title: "Three", url: "https://example.com/3" },
			{ title: "Outside the requested limit", url: "https://example.com/4" },
		],
	};

	const result = createSearchResult(page, metadata);

	assert.deepEqual(result.structuredContent, {
		provider: "brave-search",
		query: "example",
		cached: false,
		results: [
			{ title: "Two", url: "https://example.com/2", snippet: "Second snippet" },
			{ title: "Three", url: "https://example.com/3" },
		],
		truncated: true,
	});
	assert.equal(result.details.originalResultCount, 3);
	assert.deepEqual(result.content, [
		{
			type: "text",
			text: `1. Two\n   https://example.com/2\n   Second snippet\n\n2. Three\n   https://example.com/3\n\n${notice}`,
		},
	]);
});

test("reports truncation rather than an empty search when no whole URL fits", () => {
	const page = {
		results: [{ title: "One", url: `https://example.com/${"a".repeat(DEFAULT_MAX_BYTES)}` }],
	};

	const result = createSearchResult(page, metadata);

	assert.equal(result.details.originalResultCount, 1);
	assert.deepEqual(result.details.results, []);
	assert.equal(result.details.truncated, true);
	assert.deepEqual(result.content, [{ type: "text", text: notice }]);
});

test("trims diagnostics and snippets to keep the row within both output byte limits", () => {
	const page = {
		results: [{ title: "One", url: "https://example.com/1", snippet: "é".repeat(30_000) }],
		stderr: "a".repeat(DEFAULT_MAX_BYTES),
		truncated: true,
	};

	const result = createSearchResult(page, metadata);

	const content = result.content[0];
	assert.ok(content.type === "text");
	assert.ok(Buffer.byteLength(content.text) <= DEFAULT_MAX_BYTES);
	assert.ok(Buffer.byteLength(JSON.stringify(result.details)) <= DEFAULT_MAX_BYTES);
	assert.equal(result.details.truncated, true);
	assert.equal(result.details.results[0].url, "https://example.com/1");
	assert.match(result.details.results[0].snippet ?? "", /^é+$/u);
});
