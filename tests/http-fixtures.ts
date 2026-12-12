import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import type { SearchParameters } from "../extensions/web-tools/search/parameters.ts";
import { createSearchTool } from "../extensions/web-tools/search/tool.ts";
import type { ReadConfig } from "../extensions/web-tools/shared/config.ts";

const providers = {
	"brave-search": { apiKey: "brave-sentinel" },
	"perplexity-fast-search": { apiKey: "perplexity-sentinel" },
};

export const braveConfig = JSON.stringify({ providers });
export const perplexityConfig = JSON.stringify({ provider: "perplexity-fast-search", providers });

export function httpSearchFixture(config: string) {
	return function setup(
		context: TestContext,
		respond: typeof globalThis.fetch,
		readConfig: ReadConfig = async () => config,
	) {
		context.mock.timers.enable({ apis: ["Date"] });
		const exec = context.mock.fn(async () => assert.fail("Unexpected subprocess"));
		const fetch = context.mock.fn(respond);
		const timeout = new AbortController();
		const deadline = context.mock.fn((_ms: number) => timeout.signal);
		const tool = createSearchTool({ exec }, { fetch, readConfig, deadline });
		const ctx = { cwd: "/private/project" } as ExtensionToolContext;
		const search = (params: SearchParameters = { query: "example" }, signal?: AbortSignal) =>
			tool.execute("search", params, signal, undefined, ctx);
		return { search, fetch, exec, deadline, timeout };
	};
}
