import assert from "node:assert/strict";
import test from "node:test";
import { resolveResults, type UntrustedResult } from "../extensions/web-tools/search/duckduckgo.ts";
import { normalizeResults } from "../extensions/web-tools/search/results.ts";

function normalizeDuckDuckGoResults(rows: UntrustedResult[]) {
	return normalizeResults(resolveResults(rows), 20);
}

test("normalizes result text and redirect URLs", () => {
	const rawResults = [
		{
			title: "  Example \n Docs  ",
			href: "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs%3Fx%3D1%26y%3D2&rut=ignored",
			snippet: " Read\tgreat docs. ",
		},
	];

	const results = normalizeDuckDuckGoResults(rawResults);

	assert.deepEqual(results, [
		{
			title: "Example Docs",
			url: "https://example.com/docs?x=1&y=2",
			snippet: "Read great docs.",
		},
	]);
});

test("preserves non-DuckDuckGo URLs with uddg parameters", () => {
	const href = "https://example.com/?uddg=https%3A%2F%2Fevil.example%2F";

	const results = normalizeDuckDuckGoResults([{ title: "Example", href }]);

	assert.deepEqual(results, [{ title: "Example", url: "https://example.com/?uddg=https%3A%2F%2Fevil.example%2F" }]);
});

test("preserves DuckDuckGo URLs outside the redirect path", () => {
	const href = "https://duckduckgo.com/search/?uddg=https%3A%2F%2Fevil.example%2F";

	const results = normalizeDuckDuckGoResults([{ title: "Example", href }]);

	assert.deepEqual(results, [
		{ title: "Example", url: "https://duckduckgo.com/search/?uddg=https%3A%2F%2Fevil.example%2F" },
	]);
});

test("omits duplicate, unsafe, and empty results", () => {
	const rawResults = [
		{ title: "First", href: "https://example.com/" },
		{ title: "Duplicate", href: "https://example.com/" },
		{ title: "Script", href: "javascript:alert(1)" },
		{ title: "Mail", href: "mailto:test@example.com" },
		{ title: "Empty link", href: "  " },
		{ title: "", href: "https://empty.example/" },
	];

	const results = normalizeDuckDuckGoResults(rawResults);

	assert.deepEqual(results, [{ title: "First", url: "https://example.com/" }]);
});
