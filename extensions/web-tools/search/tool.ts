import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { ReadConfig } from "../shared/config.js";
import { selectProvider } from "./config.js";
import { throwIfAborted } from "./errors.js";
import { parameters, validateParameters } from "./parameters.js";
import { createProviderRegistry, type ProviderDependencies, type ProviderRegistry } from "./providers/index.js";
import { renderSearchCall, renderSearchResult } from "./render.js";
import { createSearchResult, outputSchema } from "./results.js";
import { createSearchRunner } from "./runner.js";
import type { Details } from "./types.js";

export { outputSchema, type SearchOutput } from "./results.js";

type SearchToolOptions = ProviderDependencies & {
	readConfig?: ReadConfig;
	registry?: ProviderRegistry;
};

export function createSearchTool(
	pi: Pick<ExtensionAPI, "exec">,
	options: SearchToolOptions = {},
): ToolDefinition<typeof parameters, Details> {
	const registry = options.registry ?? createProviderRegistry(pi.exec.bind(pi), options);
	const run = createSearchRunner();

	return {
		name: "web_search",
		label: "Web Search",
		description: "Search the web for ranked titles, URLs, and optional snippets. Does not fetch result pages.",
		promptSnippet: "Search the web and return titles, URLs, and optional snippets.",
		promptGuidelines: [
			"Use web_search when the user asks for current or external web information that is not available in the repository.",
			"When using web_search results in an answer, cite the relevant result URLs.",
		],
		parameters,
		outputSchema,
		annotations: {
			readOnlyHint: true,
			destructiveHint: false,
			openWorldHint: true,
		},

		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			signal ??= new AbortController().signal;
			throwIfAborted(signal);
			const startedAt = Date.now();
			const { query, limit } = validateParameters(params);
			const { provider, policy } = await selectProvider(registry, signal, options.readConfig);
			throwIfAborted(signal);
			const { page, cached } = await run(provider, query, { limit, signal, cwd: ctx.cwd }, policy);
			throwIfAborted(signal);
			return createSearchResult(page, {
				provider: provider.id,
				query,
				limit,
				cached,
				elapsedMs: Date.now() - startedAt,
			});
		},

		renderCall: renderSearchCall,
		renderResult(result, options, theme, context) {
			const name = registry.providers.get(result.details?.provider ?? "")?.name;
			return renderSearchResult(result, options, theme, context, name);
		},
	};
}

export function registerTool(pi: ExtensionAPI): void {
	pi.registerTool(createSearchTool(pi));
}
