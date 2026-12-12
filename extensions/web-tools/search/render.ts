import { formatSize, type AgentToolResult, type ToolRenderResultOptions } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { formatExpandHint, getResultText, type RenderContext, type RenderTheme } from "../shared/render.js";
import type { SearchParameters } from "./parameters.js";
import type { Details as SearchDetails } from "./types.js";

function escapeControls(value: string): string {
	return value.replace(
		/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,
		(character) => `\\u${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`,
	);
}

export function renderSearchCall(args: SearchParameters, theme: RenderTheme): Text {
	const title = theme.fg("toolTitle", theme.bold("Web Search"));
	const query = typeof args.query === "string" ? args.query.trim() : "";
	return new Text(query ? `${title} ${theme.fg("accent", escapeControls(query))}` : title, 0, 0);
}

export function renderSearchResult(
	result: AgentToolResult<SearchDetails>,
	{ expanded, isPartial }: ToolRenderResultOptions,
	theme: RenderTheme,
	context: RenderContext,
	providerName?: string,
): Text {
	if (isPartial) return new Text(theme.fg("warning", "Searching…"), 0, 0);

	const output = getResultText(result).split("\n").map(escapeControls).join("\n");
	const details = result.details;
	if (context.isError || !details) {
		return new Text(theme.fg("error", output || "Search failed"), 0, 0);
	}

	const count = details.results.length;
	const emptyStatus = details.originalResultCount > 0 ? "Results omitted" : "No results";
	const stderr = details.stderr;
	const summary = [
		count === 0 ? emptyStatus : "✓",
		escapeControls(providerName ?? details.provider ?? "Web Search"),
		count === 0 ? undefined : `${count} ${count === 1 ? "result" : "results"}`,
		`${formatSize(details.bytes)} output`,
		`${details.elapsedMs}ms`,
		details.cached ? "cached" : undefined,
		details.truncated ? "truncated" : undefined,
		stderr ? "stderr" : undefined,
	]
		.filter((part): part is string => part !== undefined)
		.join(" · ");
	let text = theme.fg(count === 0 || stderr || details.truncated ? "warning" : "success", summary);
	if (expanded && output) text += `\n${theme.fg("toolOutput", output)}`;
	else if (output) text += formatExpandHint(theme, context);
	return new Text(text, 0, 0);
}
