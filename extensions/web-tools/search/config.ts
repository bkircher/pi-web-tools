import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { SearchError, throwIfAborted, waitFor } from "./errors.js";
import type { ProviderRegistry } from "./providers/index.js";
import { isRecord } from "./types.js";

const CONFIG_FILE = "web-search.json";
export type ReadConfig = (path: string, signal: AbortSignal) => Promise<string>;

const readConfig: ReadConfig = (path, signal) => readFile(path, { encoding: "utf8", signal });

function configurationError(message: string): SearchError {
	return new SearchError("configuration", `${CONFIG_FILE}: ${message}`);
}

function requireApiKey(id: string, key: unknown): string {
	if (typeof key !== "string" || !key.trim() || /[\u0000-\u001f\u007f-\u009f]/u.test(key)) {
		throw configurationError(`Set providers.${id}.apiKey to a nonblank key without control characters`);
	}
	return key;
}

async function loadConfig(signal: AbortSignal, read: ReadConfig): Promise<Record<string, unknown>> {
	let text: string;
	try {
		text = await waitFor(read(join(getAgentDir(), CONFIG_FILE), signal), signal);
	} catch (error) {
		throwIfAborted(signal);
		if (isRecord(error) && error.code === "ENOENT") return {};
		throw configurationError("Could not read the file");
	}

	throwIfAborted(signal);
	let config: unknown;
	try {
		config = JSON.parse(text);
	} catch {
		throw configurationError("Invalid JSON");
	}
	if (!isRecord(config)) throw configurationError("Expected a JSON object");
	return config;
}

/** Select from one snapshot. Neither the file nor the key is kept by the registry. */
export async function selectProvider(registry: ProviderRegistry, signal: AbortSignal, read: ReadConfig = readConfig) {
	throwIfAborted(signal);
	const config = await loadConfig(signal, read);
	throwIfAborted(signal);
	const id = config.provider === undefined ? registry.defaultId : config.provider;
	const factory = typeof id === "string" ? registry.providers.get(id) : undefined;
	if (typeof id !== "string" || !id.trim() || !factory) {
		throw configurationError(`Choose a provider from: ${[...registry.providers.keys()].join(", ")}`);
	}

	const providers = config.providers;
	if (providers !== undefined && !isRecord(providers)) throw configurationError("Expected providers to be an object");
	const entry = providers?.[id];
	if (entry !== undefined && !isRecord(entry)) {
		throw configurationError(`Expected providers.${id} to be an object`);
	}

	try {
		const provider = factory.requiresApiKey ? factory.create(requireApiKey(id, entry?.apiKey)) : factory.create();
		return { provider, policy: factory.policy };
	} catch (error) {
		throwIfAborted(signal);
		if (error instanceof SearchError) throw error;
		throw configurationError(`Could not initialize ${factory.name}`);
	}
}
