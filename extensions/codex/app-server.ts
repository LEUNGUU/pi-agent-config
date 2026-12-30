/**
 * Runs OpenAI Responses requests through `codex app-server`. Codex keeps the
 * credentials and talks to the model; pi keeps the history and runs the tools.
 *
 * One Codex thread stays open per pi session, because a new thread always misses
 * the prompt cache. When the model calls tools, Codex waits for the results; the
 * next pi request delivers them. A request that does not extend the thread's
 * history exactly (edit, branch, compaction, other tools) starts a new thread.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";

type Item = Record<string, any>;
type Emit = (event: Item) => void;

interface Run {
	emit: Emit;
	close: () => void;
	/** False until the turn starts: Codex first echoes the injected history as raw items. */
	live: boolean;
	indexes: Map<string, number>;
	output: Item[];
	usage?: Item;
	responseId?: string;
}

interface Thread {
	id: string;
	/** Model, instructions and tools; these are fixed for the life of a thread. */
	setup: string;
	effort?: string;
	history: string[];
	turnId?: string;
	/** Tool calls the model made that have no result yet. */
	held: Set<string>;
	/** Codex's open request per tool call, and results that arrived before it. */
	requests: Map<string, number | string>;
	results: Map<string, Item>;
	run?: Run;
}

// Codex reserves these names for its own MCP tools.
const toWire = (name: string) => (/^mcp(__|$)/.test(name) ? `pi_${name}` : name);
const fromWire = (name: string) => (/^pi_mcp(__|$)/.test(name) ? name.slice(3) : name);

const isModelOutput = (item: Item) =>
	item.type === "reasoning" || item.type === "function_call" || (item.type === "message" && item.role === "assistant");

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

function toCodexItem(item: Item): Item {
	if (item.type === "function_call") return { ...item, name: toWire(item.name) };
	if (item.type !== undefined && item.type !== "message") return item;
	const content = typeof item.content === "string" ? [{ type: "input_text", text: item.content }] : item.content;
	return { ...item, type: "message", content };
}

/** Identity of an item, equal for what Codex returned and what pi replays later. */
function fingerprint(item: Item): string {
	if (item.type === "reasoning") return `reasoning ${item.id}`;
	if (item.type === "function_call") {
		return JSON.stringify([item.call_id, item.name, parseJson(item.arguments) ?? item.arguments]);
	}
	if (item.type === "function_call_output") return JSON.stringify([item.call_id, item.output]);
	if (item.type !== undefined && item.type !== "message") return JSON.stringify(item);
	const content = item.content;
	const text = typeof content === "string" ? content : content.map((c: Item) => c.text ?? c.image_url ?? "").join("\n");
	return JSON.stringify([item.role, text]);
}

function toToolResult(output: string | Item[]): Item {
	const parts = typeof output === "string" ? [{ type: "input_text", text: output }] : output;
	return {
		success: true,
		contentItems: parts.map((part: Item) =>
			part.type === "input_image"
				? { type: "inputImage", imageUrl: part.image_url }
				: { type: "inputText", text: part.text },
		),
	};
}

/** Error text that pi's own patterns sort into overflow, retryable, or final. */
function describeError(error: Item | null | undefined): { code: string; message: string } {
	const message = [error?.message, error?.additionalDetails].filter(Boolean).join(" ") || "Codex ended the turn early";
	const info = error?.codexErrorInfo;
	if (info === "contextWindowExceeded") return { code: "context_length_exceeded", message };
	// "Too many tokens" is Bedrock's throttling text, but pi reads it as context overflow without this prefix.
	if (info === "rateLimitExceeded" || /too many tokens|throttl/i.test(message)) return { code: "rate limit", message };
	if (info === "usageLimitExceeded") return { code: "quota exceeded", message };
	return { code: typeof info === "string" ? info : "codex", message };
}

export class CodexAppServer {
	private readonly child: ChildProcess;
	private readonly pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
	private readonly threads = new Map<string, Thread>();
	// shortcut: one open thread per session until the server closes; add eviction if one pi process runs many sessions.
	private readonly sessions = new Map<string, Thread>();
	private readonly ready: Promise<unknown>;
	private nextId = 0;
	private stderr = "";
	closed = false;

	constructor(command = "codex") {
		// tmpdir: Codex must not pick up a project's .codex settings.
		this.child = spawn(command, ["app-server"], { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
		this.child.stderr!.on("data", (data) => {
			this.stderr = (this.stderr + data).slice(-500);
		});
		this.child.stdin!.on("error", () => {});
		this.child.on("error", (error) => this.fail(`Cannot run ${command}: ${error.message}`));
		this.child.on("exit", (code) => this.fail(`codex app-server exited (${code}). ${this.stderr}`));
		createInterface({ input: this.child.stdout! }).on("line", (line) => {
			const message = parseJson(line) as Item | undefined;
			if (message) this.receive(message);
		});
		this.ready = this.request("initialize", {
			clientInfo: { name: "pi-codex", version: "1" },
			capabilities: { experimentalApi: true },
		});
		this.ready.catch(() => {});
	}

	/** A fetch for pi's OpenAI Responses client. Errors go into the stream so that their text survives. */
	fetchFor(sessionId: string | undefined): typeof fetch {
		return (async (_url: unknown, init: RequestInit) => {
			const body = JSON.parse(init.body as string);
			const encoder = new TextEncoder();
			const stream = new ReadableStream<Uint8Array>({
				start: (controller) => {
					let open = true;
					const emit: Emit = (event) => {
						if (open) controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
					};
					const close = () => {
						if (open) controller.close();
						open = false;
					};
					this.respond(body, sessionId, init.signal ?? undefined, emit, close).catch((error) => {
						emit({ type: "response.failed", response: { error: { code: "codex", message: error.message } } });
						close();
					});
				},
			});
			return new Response(stream, { headers: { "content-type": "text/event-stream" } });
		}) as typeof fetch;
	}

	close(): void {
		this.fail("codex app-server was closed");
		this.child.stdin!.end();
		this.child.kill();
		// Codex can take seconds to stop; pi must not wait for it.
		this.child.stdout!.destroy();
		this.child.stderr!.destroy();
		this.child.unref();
	}

	private async respond(body: Item, sessionId: string | undefined, signal: AbortSignal | undefined, emit: Emit, close: () => void) {
		const [first] = body.input as Item[];
		const hasInstructions = (first?.role === "developer" || first?.role === "system") && typeof first.content === "string";
		const instructions = hasInstructions ? first.content : "";
		const input: Item[] = hasInstructions ? body.input.slice(1) : body.input;
		const tools = (body.tools ?? []).map((tool: Item) => ({
			type: "function",
			name: toWire(tool.name),
			description: tool.description ?? "",
			inputSchema: tool.parameters,
		}));
		const setup = JSON.stringify([body.model, instructions, tools]);
		const effort: string | undefined = body.reasoning?.effort;
		const history = input.map(fingerprint);

		const previous = sessionId ? this.sessions.get(sessionId) : undefined;
		// A side request can use the session's ID while its main request still runs.
		const keep = sessionId !== undefined && !previous?.run;
		const run: Run = { emit, close, live: false, indexes: new Map(), output: [] };

		let thread: Thread;
		let added = previous && keep ? this.newItems(previous, setup, effort, input, history) : undefined;
		if (previous && added) {
			thread = previous;
			thread.run = run;
		} else {
			if (previous && keep) this.drop(previous);
			added = input;
			await this.ready;
			const started = await this.request("thread/start", {
				model: body.model,
				cwd: tmpdir(),
				ephemeral: true,
				// Without these two, Codex adds its own tools, instructions and MCP servers.
				isolatedDynamicTools: true,
				environments: [],
				experimentalRawEvents: true,
				baseInstructions: instructions,
				developerInstructions: "",
				dynamicTools: tools,
				// pi truncates tool output and compacts by itself; Codex would cut at 10,000 tokens.
				config: { tool_output_token_limit: 1_000_000, model_auto_compact_token_limit: 100_000_000 },
			});
			thread = {
				id: started.thread.id,
				setup,
				history: [],
				held: new Set(),
				requests: new Map(),
				results: new Map(),
				run,
			};
			this.threads.set(thread.id, thread);
			if (keep) this.sessions.set(sessionId, thread);
		}
		thread.history = history;
		thread.effort = effort;

		const abort = () => this.failRun(thread, { code: "aborted", message: "Request was aborted" });
		if (signal?.aborted) return abort();
		signal?.addEventListener("abort", abort, { once: true });
		run.close = () => {
			signal?.removeEventListener("abort", abort);
			close();
		};

		try {
			const results = added.splice(0, thread.held.size);
			// Codex places items injected now after the tool results it is still waiting for.
			if (added.length > 0) {
				await this.request("thread/inject_items", { threadId: thread.id, items: added.map(toCodexItem) });
			}
			if (thread.run !== run) return;
			if (results.length > 0) {
				run.live = true;
				thread.held.clear();
				for (const item of results) {
					thread.results.set(item.call_id, toToolResult(item.output));
					this.deliver(thread, item.call_id);
				}
			} else {
				await this.request("turn/start", {
					threadId: thread.id,
					input: [],
					effort,
					summary: body.reasoning?.summary,
				});
			}
		} catch (error) {
			this.failRun(thread, { code: "codex", message: (error as Error).message });
		}
	}

	/** The items to add to an open thread, or undefined when the request does not extend it. */
	private newItems(thread: Thread, setup: string, effort: string | undefined, input: Item[], history: string[]): Item[] | undefined {
		if (thread.setup !== setup || !thread.history.every((entry, index) => entry === history[index])) return undefined;
		const added = input.slice(thread.history.length);
		if (added.length === 0 || added.some(isModelOutput)) return undefined;
		if (thread.held.size === 0) return added;
		// A turn that waits for tools keeps its effort.
		if (thread.effort !== effort) return undefined;
		const answered = new Set(added.slice(0, thread.held.size).map((item) => item.call_id));
		return [...thread.held].every((id) => answered.has(id)) ? added : undefined;
	}

	private receive(message: Item): void {
		if (message.id !== undefined && !message.method) {
			const pending = this.pending.get(message.id);
			this.pending.delete(message.id);
			if (message.error) pending?.reject(new Error(message.error.message));
			else pending?.resolve(message.result);
			return;
		}
		const params: Item = message.params ?? {};
		const thread = this.threads.get(params.threadId);
		if (message.id !== undefined) {
			if (message.method === "item/tool/call" && thread) {
				thread.requests.set(params.callId, message.id);
				this.deliver(thread, params.callId);
			} else {
				// Codex must not act by itself, so every approval or input request is refused.
				this.send({ id: message.id, error: { code: -32601, message: "Not supported by pi" } });
			}
			return;
		}
		if (thread) this.notify(thread, message.method, params);
	}

	private notify(thread: Thread, method: string, params: Item): void {
		const run = thread.run;
		if (method === "turn/started") {
			thread.turnId = params.turn.id;
			if (run) run.live = true;
			return;
		}
		if (method === "turn/completed") {
			thread.turnId = undefined;
			if (!run) this.drop(thread); // The turn ended while pi was running its tools.
			else if (params.turn.status === "completed" && run.usage) this.finish(thread, run);
			else this.failRun(thread, describeError(params.turn.error));
			return;
		}
		if (!run?.live) return;

		const index = (id: string) => {
			if (!run.indexes.has(id)) run.indexes.set(id, run.indexes.size);
			return run.indexes.get(id)!;
		};
		switch (method) {
			case "item/started": {
				const { id, type } = params.item;
				if (type === "agentMessage") {
					run.emit({ type: "response.output_item.added", output_index: index(id), item: { type: "message", id, role: "assistant", content: [] } });
				} else if (type === "reasoning") {
					run.emit({ type: "response.output_item.added", output_index: index(id), item: { type: "reasoning", id, summary: [] } });
				}
				break;
			}
			case "item/agentMessage/delta":
				run.emit({ type: "response.output_text.delta", output_index: index(params.itemId), delta: params.delta });
				break;
			case "item/reasoning/summaryPartAdded":
				if (params.summaryIndex > 0) {
					run.emit({ type: "response.reasoning_summary_part.done", output_index: index(params.itemId) });
				}
				break;
			case "item/reasoning/summaryTextDelta":
				run.emit({ type: "response.reasoning_summary_text.delta", output_index: index(params.itemId), delta: params.delta });
				break;
			case "rawResponseItem/completed": {
				if (!isModelOutput(params.item)) break;
				const { internal_chat_message_metadata_passthrough: _, ...item } = params.item;
				if (item.type === "function_call") item.name = fromWire(item.name);
				run.output.push(item);
				run.emit({ type: "response.output_item.done", output_index: index(item.id), item });
				break;
			}
			case "rawResponse/completed":
				run.usage = params.usage ?? {};
				run.responseId = params.responseId;
				// Without tool calls, Codex decides whether the turn is over; wait for turn/completed.
				if (run.output.some((item) => item.type === "function_call")) this.finish(thread, run);
				break;
			case "error":
				// Codex repeats a failed request. That is only safe before pi has shown any output.
				if (!params.willRetry || run.indexes.size > 0) this.failRun(thread, describeError(params.error));
				break;
		}
	}

	private finish(thread: Thread, run: Run): void {
		const usage = run.usage!;
		thread.run = undefined;
		thread.history.push(...run.output.map(fingerprint));
		const calls = run.output.filter((item) => item.type === "function_call");
		thread.held = new Set(calls.map((item) => item.call_id));

		// Codex answers unknown tools and broken arguments itself and goes on without pi.
		const tools = new Set((JSON.parse(thread.setup)[2] as Item[]).map((tool) => tool.name));
		const reusable = calls.every((item) => tools.has(toWire(item.name)) && parseJson(item.arguments) !== undefined);
		if (!reusable || ![...this.sessions.values()].includes(thread)) this.drop(thread);

		run.emit({
			type: "response.completed",
			response: {
				id: run.responseId,
				status: "completed",
				usage: {
					input_tokens: usage.inputTokens,
					input_tokens_details: { cached_tokens: usage.cachedInputTokens, cache_write_tokens: usage.cacheWriteInputTokens },
					output_tokens: usage.outputTokens,
					output_tokens_details: { reasoning_tokens: usage.reasoningOutputTokens },
					total_tokens: usage.totalTokens,
				},
			},
		});
		run.close();
	}

	/** End the request with an error. pi drops failed replies from its history, so the thread is no longer usable. */
	private failRun(thread: Thread, error: { code: string; message: string }): void {
		const run = thread.run;
		thread.run = undefined;
		this.drop(thread);
		run?.emit({ type: "response.failed", response: { status: "failed", error } });
		run?.close();
	}

	private drop(thread: Thread): void {
		if (!this.threads.delete(thread.id)) return;
		for (const [key, value] of this.sessions) if (value === thread) this.sessions.delete(key);
		if (this.closed) return;
		const stop = thread.turnId
			? this.request("turn/interrupt", { threadId: thread.id, turnId: thread.turnId }).catch(() => {})
			: Promise.resolve();
		void stop.then(() => this.request("thread/unsubscribe", { threadId: thread.id })).catch(() => {});
	}

	private deliver(thread: Thread, callId: string): void {
		const id = thread.requests.get(callId);
		const result = thread.results.get(callId);
		if (id === undefined || !result) return;
		thread.requests.delete(callId);
		thread.results.delete(callId);
		this.send({ id, result });
	}

	private request(method: string, params: Item): Promise<any> {
		if (this.closed) return Promise.reject(new Error("codex app-server is not running"));
		const id = ++this.nextId;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.send({ id, method, params });
		});
	}

	private send(message: Item): void {
		this.child.stdin!.write(`${JSON.stringify(message)}\n`);
	}

	private fail(message: string): void {
		if (this.closed) return;
		this.closed = true;
		for (const { reject } of this.pending.values()) reject(new Error(message));
		this.pending.clear();
		for (const thread of [...this.threads.values()]) this.failRun(thread, { code: "codex", message });
	}
}
