import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { CodexAppServer } from "../extensions/codex/app-server.ts";

// A stand-in for `codex app-server`. The last user text selects what the model does.
const FAKE = `#!/usr/bin/env node
const fs = require("node:fs");
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let threads = 0, turns = 0, calls = 0, asks = new Map();
const usage = { inputTokens: 10, cachedInputTokens: 4, cacheWriteInputTokens: 1, outputTokens: 5, reasoningOutputTokens: 0, totalTokens: 15 };
const last = {};
function reply(threadId, text) {
  const n = (threadId, method, p) => send({ method, params: { threadId, ...p } });
  if (text === "tools") {
    const ids = ["a", "b"].map((x) => "call_" + x + ++calls);
    ids.forEach((id) => n(threadId, "rawResponseItem/completed", { item: { type: "function_call", id: "fc_" + id, call_id: id, name: "pi_mcp__look", arguments: '{ "q":1 }' } }));
    n(threadId, "rawResponse/completed", { responseId: "r", usage });
    asks.set(threadId, ids.length);
    ids.forEach((callId) => send({ id: "ask_" + callId + "@" + threadId, method: "item/tool/call", params: { threadId, callId, tool: "pi_mcp__look", arguments: {} } }));
    return;
  }
  if (text === "hang") return;
  if (text === "throttle") {
    n(threadId, "turn/completed", { turn: { status: "failed", error: { message: "Too many tokens, please wait before trying again.", codexErrorInfo: "other" } } });
    return;
  }
  const item = { type: "agentMessage", id: "m" + turns };
  n(threadId, "item/started", { item });
  n(threadId, "item/agentMessage/delta", { itemId: item.id, delta: "ok" });
  n(threadId, "rawResponseItem/completed", { item: { type: "message", role: "assistant", id: item.id, content: [{ type: "output_text", text: "ok" }] } });
  n(threadId, "rawResponse/completed", { responseId: "r", usage });
  n(threadId, "turn/completed", { turn: { status: "completed" } });
}
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  fs.appendFileSync(process.env.FAKE_CODEX_LOG, line + "\\n");
  const m = JSON.parse(line);
  if (!m.method) {
    const threadId = m.id.split("@")[1];
    asks.set(threadId, asks.get(threadId) - 1);
    if (asks.get(threadId) === 0) reply(threadId, "text");
    return;
  }
  const p = m.params;
  if (m.method === "thread/start") return send({ id: m.id, result: { thread: { id: "t" + ++threads } } });
  if (m.method === "thread/inject_items") {
    last[p.threadId] = p.items.at(-1).content?.[0].text;
    // Codex echoes the injected history; it must not reach pi.
    for (const item of p.items) send({ method: "rawResponseItem/completed", params: { threadId: p.threadId, item } });
  }
  send({ id: m.id, result: {} });
  if (m.method === "turn/start") {
    send({ method: "turn/started", params: { threadId: p.threadId, turn: { id: "u" + ++turns } } });
    reply(p.threadId, last[p.threadId]);
  }
});
`;

const dir = mkdtempSync(join(tmpdir(), "codex-test-"));
const command = join(dir, "codex");
const log = join(dir, "log");
writeFileSync(command, FAKE);
chmodSync(command, 0o755);
process.env.FAKE_CODEX_LOG = log;
const server = new CodexAppServer(command);
after(() => {
	server.close();
	rmSync(dir, { recursive: true, force: true });
});

const sent = () => readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const count = (method: string) => sent().filter((message) => message.method === method).length;
const user = (text: string) => ({ role: "user", content: [{ type: "input_text", text }] });
const tools = [{ type: "function", name: "mcp__look", description: "", parameters: { type: "object" } }];

async function ask(session: string | undefined, input: any[], extra: any = {}, signal?: AbortSignal) {
	const body = { model: "m", tools, reasoning: { effort: "low" }, input: [{ role: "developer", content: "SYS" }, ...input], ...extra };
	const response = await server.fetchFor(session)("http://x", { method: "POST", body: JSON.stringify(body), signal });
	const events = (await response.text()).trim().split("\n\n").map((chunk) => JSON.parse(chunk.split("\ndata: ")[1]));
	const items = events.filter((event) => event.type === "response.output_item.done").map((event) => event.item);
	return { events, items, end: events.at(-1) };
}
const results = (items: any[]) => items.map((item) => ({ type: "function_call_output", call_id: item.call_id, output: `R ${item.call_id}` }));
// pi parses and rewrites the arguments before it replays a call.
const replay = (items: any[]) => items.map((item) => (item.arguments ? { ...item, arguments: JSON.stringify(JSON.parse(item.arguments)) } : item));

test("keeps one thread across tool calls and turns", async () => {
	const first = [user("tools")];
	const a = await ask("s1", first);
	assert.equal(a.end.type, "response.completed");
	assert.deepEqual(a.items.map((item) => item.name), ["mcp__look", "mcp__look"]);

	const second = [...first, ...replay(a.items), ...results(a.items)];
	const b = await ask("s1", second);
	assert.deepEqual(b.items.map((item) => item.content[0].text), ["ok"]);
	assert.equal(b.end.response.usage.input_tokens_details.cached_tokens, 4);

	await ask("s1", [...second, ...b.items, user("more")]);
	assert.equal(count("thread/start"), 1);
	assert.equal(count("turn/start"), 2);
	const start = sent().find((message) => message.method === "thread/start").params;
	assert.equal(start.isolatedDynamicTools, true);
	assert.deepEqual(start.environments, []);
	assert.equal(start.baseInstructions, "SYS");
	assert.equal(start.dynamicTools[0].name, "pi_mcp__look");
	const answers = sent().filter((message) => !message.method).map((message) => message.result.contentItems[0].text);
	assert.deepEqual(answers, a.items.map((item) => `R ${item.call_id}`));
});

test("starts a new thread when the history, tools or effort of a waiting turn change", async () => {
	const a = await ask("s2", [user("tools")]);
	const before = count("thread/start");
	const next = [user("tools"), ...replay(a.items), ...results(a.items), user("text")];
	await ask("s2", next, { reasoning: { effort: "high" } });
	assert.equal(count("thread/start"), before + 1);
	await ask("s2", [user("edited")]);
	assert.equal(count("thread/start"), before + 2);
	await ask("s2", [user("edited"), user("text")], { tools: [] });
	assert.equal(count("thread/start"), before + 3);
});

test("a side request does not disturb the running one", async () => {
	const abort = new AbortController();
	const main = ask("s3", [user("hang")], {}, abort.signal);
	const side = await ask("s3", [user("text")]);
	assert.equal(side.end.type, "response.completed");
	abort.abort();
	assert.equal((await main).end.type, "response.failed");
	assert.equal((await ask("s3", [user("hang"), user("text")])).end.type, "response.completed");
});

test("reports throttling as a rate limit, not as context overflow", async () => {
	const { end } = await ask(undefined, [user("throttle")]);
	assert.equal(end.response.error.code, "rate limit");
});

test("reports a missing codex command", async () => {
	const missing = new CodexAppServer(join(dir, "missing"));
	const response = await missing.fetchFor(undefined)("http://x", { method: "POST", body: JSON.stringify({ model: "m", input: [user("x")] }) });
	assert.match(await response.text(), /Cannot run/);
	assert.equal(missing.closed, true);
});
