/**
 * codex: a provider that sends GPT requests through the installed `codex` CLI,
 * the way pi-claude-code does for Claude. pi never sees Codex's credentials.
 *
 * The model list comes from Codex. pi stores it and refreshes it in interactive mode.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
	createProvider,
	type Model,
	type SimpleStreamOptions,
	streamSimpleOpenAIResponses,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CodexAppServer } from "./codex/app-server.ts";

const API = "codex-app-server";
const PROVIDER = "codex";
const run = promisify(execFile);

let server: CodexAppServer | undefined;
let installed: Promise<boolean> | undefined;
const isInstalled = () => (installed ??= run("codex", ["--version"]).then(() => true, () => false));

function stream(model: Model<any>, context: TranscriptContext, options?: SimpleStreamOptions) {
	if (!server || server.closed) server = new CodexAppServer();
	const sessionId = options?.cacheRetention === "none" ? undefined : options?.sessionId;
	return streamSimpleOpenAIResponses(model, context, { ...options, fetch: server.fetchFor(sessionId) });
}

async function fetchModels({ signal }: { signal: AbortSignal }): Promise<Model<any>[]> {
	const { stdout } = await run("codex", ["debug", "models"], { maxBuffer: 64 * 1024 * 1024, signal });
	const known = new Map([...getBuiltinModels("openai"), ...getBuiltinModels("amazon-bedrock")].map((m) => [m.id as string, m]));
	return (JSON.parse(stdout).models as any[])
		.filter((entry) => entry.visibility === "list")
		.map((entry) => {
			const efforts = new Set(entry.supported_reasoning_levels.map((level: any) => level.effort));
			// Codex's extra "ultra" level is left out: it starts Codex's own subagents.
			const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
			const builtin = known.get(entry.slug);
			return {
				id: entry.slug,
				name: `${entry.display_name} (Codex)`,
				api: API,
				provider: PROVIDER,
				baseUrl: "process://codex",
				reasoning: efforts.size > 0,
				thinkingLevelMap: Object.fromEntries(levels.map((level) => [level, efforts.has(level) ? level : null])),
				input: entry.input_modalities.filter((kind: string) => kind === "text" || kind === "image"),
				inputLimits: builtin?.inputLimits,
				cost: builtin?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: Math.floor((entry.context_window * entry.effective_context_window_percent) / 100),
				maxTokens: builtin?.maxTokens ?? 128_000,
				compat: { supportsMidConvoSystemMessages: true },
			} as Model<any>;
		});
}

export default function (pi: ExtensionAPI) {
	const provider = createProvider({
		id: PROVIDER,
		name: "Codex CLI",
		baseUrl: "process://codex",
		auth: {
			apiKey: {
				name: "Codex CLI login",
				async resolve() {
					// The key is a placeholder: Codex signs in by itself.
					return (await isInstalled()) ? { auth: { apiKey: "codex-cli" }, source: "Codex CLI" } : undefined;
				},
			},
		},
		models: [],
		fetchModels,
		api: { [API]: { stream, streamSimple: stream } },
	});
	const refresh = provider.refreshModels!;
	provider.refreshModels = async (context) => {
		// `pi -p` only restores a stored list. Reading Codex's list is a local command, so the first run may do it.
		const first = !context.stored && !context.allowNetwork && (await isInstalled());
		return refresh(first ? { ...context, allowNetwork: true } : context);
	};
	pi.registerProvider(provider);

	pi.on("session_shutdown", () => {
		server?.close();
		server = undefined;
	});
}
