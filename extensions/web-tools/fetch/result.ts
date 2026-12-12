import { type JsonValue, StringEnum } from "@earendil-works/pi-ai";
import { formatSize, type AgentToolResult, type TruncationResult } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { DUMP_MODES, type DumpMode, type Execution, type Request } from "../shared/obscura.js";
import { formatTruncationNotice, limitText, makePrefixPreview, type LimitedText } from "../shared/output.js";
import type { Details } from "./types.js";

export const outputSchema = Type.Object({
	url: Type.String(),
	mode: Type.Unsafe<"dump" | "eval">(StringEnum(["dump", "eval"] as const)),
	dump: Type.Optional(Type.Unsafe<DumpMode>(StringEnum(DUMP_MODES))),
	output: Type.String(),
	truncated: Type.Boolean(),
	totalBytes: Type.Number(),
	totalLines: Type.Number(),
	fullOutputPath: Type.Optional(Type.String()),
	stderr: Type.Optional(Type.String()),
});

export type FetchOutput = Static<typeof outputSchema>;

function formatOutput(
	execution: Execution,
	stderr: string | undefined,
	firstLinePreview: { content: string; bytes: number } | undefined,
): LimitedText {
	const { output } = execution;
	const { truncation } = output;
	let text = firstLinePreview?.content ?? truncation.content;

	if (output.truncated) {
		if (firstLinePreview) {
			text += `\n\n[Output truncated: first line exceeds the ${formatSize(truncation.maxBytes)} output limit.`;
			text += ` Showing the first ${formatSize(firstLinePreview.bytes)} of ${formatSize(truncation.totalBytes)}.`;
		} else {
			text += `\n\n[Output truncated: showing ${truncation.outputLines} of ${truncation.totalLines} lines`;
			text += ` (${formatSize(truncation.outputBytes)} of ${formatSize(truncation.totalBytes)}).`;
		}
		text += ` Full output saved to: ${output.fullOutputPath}]`;
	}

	if (!text) text = "No content returned.";
	if (stderr) text += `\n\n[Obscura stderr]\n${stderr}`;

	const retentionDetails = output.truncated ? `Full page output saved to: ${output.fullOutputPath}` : undefined;
	return limitText(text, formatTruncationNotice("Tool output", retentionDetails));
}

export function createResult(request: Request, execution: Execution, elapsedMs: number): AgentToolResult<Details> {
	const { output } = execution;
	const { truncation } = output;
	const firstLinePreview =
		output.truncated && truncation.firstLineExceedsLimit
			? makePrefixPreview(output.text, truncation.maxBytes)
			: undefined;
	const pageOutput = firstLinePreview?.content ?? truncation.content;
	const limitedStderr = execution.stderr
		? limitText(execution.stderr, formatTruncationNotice("Obscura stderr"))
		: undefined;
	const formattedOutput = formatOutput(execution, execution.stderr, firstLinePreview);
	let effectiveTruncation: TruncationResult | undefined;
	if (formattedOutput.truncation.truncated) {
		effectiveTruncation = formattedOutput.truncation;
	} else if (output.truncated) {
		effectiveTruncation = { ...truncation, truncated: true };
	}
	const outputDetails = effectiveTruncation
		? {
				truncated: true as const,
				truncation: effectiveTruncation,
				...(output.truncated ? { fullOutputPath: output.fullOutputPath } : {}),
			}
		: { truncated: false as const };
	const commonDetails = {
		url: request.url,
		waitUntil: request.waitUntil,
		wait: request.wait,
		timeout: request.timeout,
		stealth: true as const,
		proxy: Boolean(request.proxy),
		elapsedMs,
		bytes: truncation.totalBytes,
		...outputDetails,
		...(limitedStderr ? { stderr: limitedStderr.text } : {}),
	};
	const details: Details =
		request.mode === "eval"
			? { ...commonDetails, mode: "eval", eval: request.script }
			: {
					...commonDetails,
					mode: "dump",
					dump: request.dump,
					...(request.selector ? { selector: request.selector } : {}),
				};
	const structuredContent: FetchOutput = {
		url: request.url,
		...(request.mode === "dump" ? { mode: "dump" as const, dump: request.dump } : { mode: "eval" as const }),
		output: pageOutput,
		truncated: output.truncated,
		totalBytes: truncation.totalBytes,
		totalLines: truncation.totalLines,
		...(output.truncated ? { fullOutputPath: output.fullOutputPath } : {}),
		...(limitedStderr ? { stderr: limitedStderr.text } : {}),
	};

	return {
		content: [{ type: "text", text: formattedOutput.text }],
		details,
		structuredContent: structuredContent as JsonValue,
	};
}
