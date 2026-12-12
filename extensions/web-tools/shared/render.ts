import type { AgentToolResult, KeybindingHints, Theme } from "@earendil-works/pi-coding-agent";

export type RenderContext = { isError: boolean } & Pick<KeybindingHints, "keyHint">;
export type RenderTheme = Pick<Theme, "fg" | "bold">;

export function formatExpandHint(theme: RenderTheme, context: RenderContext): string {
	return `${theme.fg("muted", " (")}${context.keyHint("app.tools.expand", "to expand")}${theme.fg("muted", ")")}`;
}

export function getResultText(result: AgentToolResult<unknown>): string {
	return result.content
		.filter((block): block is { type: "text"; text: string } => block.type === "text")
		.map((block) => block.text)
		.join("\n");
}
