import assert from "node:assert/strict";
import test from "node:test";
import { createExecution, searchPage } from "./ddg-fixtures.ts";

async function searchLinks(results: unknown[]) {
	const page = await searchPage(({ url }) => createExecution({ pageUrl: url, challenge: false, results }));
	return page.results;
}

test("normalizes result text and redirect URLs", async () => {
	const rawResults = [
		{
			title: "  Example \n Docs  ",
			href: "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs%3Fx%3D1%26y%3D2&rut=ignored",
			snippet: " Read\tgreat docs. ",
		},
	];

	const results = await searchLinks(rawResults);

	assert.deepEqual(results, [
		{
			title: "Example Docs",
			url: "https://example.com/docs?x=1&y=2",
			snippet: "Read great docs.",
		},
	]);
});

test("preserves non-DuckDuckGo URLs with uddg parameters", async () => {
	const href = "https://example.com/?uddg=https%3A%2F%2Fevil.example%2F";

	const results = await searchLinks([{ title: "Example", href }]);

	assert.deepEqual(results, [{ title: "Example", url: "https://example.com/?uddg=https%3A%2F%2Fevil.example%2F" }]);
});

test("preserves DuckDuckGo URLs outside the redirect path", async () => {
	const href = "https://duckduckgo.com/search/?uddg=https%3A%2F%2Fevil.example%2F";

	const results = await searchLinks([{ title: "Example", href }]);

	assert.deepEqual(results, [
		{ title: "Example", url: "https://duckduckgo.com/search/?uddg=https%3A%2F%2Fevil.example%2F" },
	]);
});

test("resolves relative links and only unwraps redirects on DuckDuckGo hosts", async () => {
	const rows = [
		{ title: "Relative", href: "/about" },
		{ title: "Redirect", href: "/l/?uddg=https%3A%2F%2Fexample.com%2F" },
		{ title: "Other host", href: "https://notduckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F" },
	];

	const results = await searchLinks(rows);

	assert.deepEqual(results, [
		{ title: "Relative", url: "https://html.duckduckgo.com/about" },
		{ title: "Redirect", url: "https://example.com/" },
		{ title: "Other host", url: "https://notduckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F" },
	]);
});

test("omits duplicate, unsafe, and empty results", async () => {
	const rawResults = [
		{ title: "First", href: "https://example.com/" },
		{ title: "Duplicate", href: "https://example.com/" },
		{ title: "Script", href: "javascript:alert(1)" },
		{ title: "Mail", href: "mailto:test@example.com" },
		{ title: "Unsafe redirect", href: "/l/?uddg=javascript%3Aalert(1)" },
		{ title: "Invalid redirect", href: "/l/?uddg=not-a-url" },
		{ title: "Credentials", href: "https://user:password@example.com/" },
		{ title: "Empty link", href: "  " },
		{ title: "", href: "https://empty.example/" },
	];

	const results = await searchLinks(rawResults);

	assert.deepEqual(results, [{ title: "First", url: "https://example.com/" }]);
});
