import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

export const CONFIG_FILE = "web-tools.json";
export type ReadConfig = (path: string, signal: AbortSignal) => Promise<string>;

const readConfig: ReadConfig = (path, signal) => readFile(path, { encoding: "utf8", signal });

export function readConfigFile(signal: AbortSignal, read: ReadConfig = readConfig): Promise<string> {
	return read(join(getAgentDir(), CONFIG_FILE), signal);
}
