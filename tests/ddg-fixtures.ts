import assert from "node:assert/strict";
import {
	createDdgHtmlSearch,
	type RunObscura,
} from "../extensions/web-tools/search/providers/ddg-html-search/index.ts";
import { normalizePage } from "../extensions/web-tools/search/results.ts";
import type { Exec } from "../extensions/web-tools/shared/obscura.ts";
import { scan as scanOutput } from "../extensions/web-tools/shared/output.ts";

export async function createExecution(value: unknown, stderr?: string) {
	const output = await scanOutput([Buffer.from(JSON.stringify(value))]);
	assert.equal(output.truncated, false);
	return { output, stderr };
}

export async function searchPage(
	runObscura: RunObscura,
	{
		query = "example",
		exec = async () => assert.fail("Unexpected subprocess"),
		signal = new AbortController().signal,
	}: { query?: string; exec?: Exec; signal?: AbortSignal } = {},
) {
	const provider = createDdgHtmlSearch(exec, runObscura);
	const page = await provider.search(query, { cwd: "/project", limit: 20, signal });
	return normalizePage(page, 20);
}
