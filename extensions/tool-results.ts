/**
 * Tool Results Extension
 *
 * Three changes from Oppi (huggingface/oppi), done with hooks so the stock tools stay in place:
 * - bash: a 300-second default timeout when the model gives none.
 * - bash: cut long output as 1/3 head + 2/3 tail instead of tail only, so the first error stays.
 * - edit: return the diff of the changed lines instead of a bare "Successfully replaced".
 */

import { closeSync, openSync, readSync, statSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const DEFAULT_TIMEOUT_S = 300;
const DIFF_MAX_CHARS = 3000;

function readRange(fd: number, start: number, length: number): Buffer {
	const buf = Buffer.alloc(length);
	let offset = 0;
	while (offset < length) {
		const n = readSync(fd, buf, offset, length - offset, start + offset);
		if (n <= 0) break;
		offset += n;
	}
	return buf.subarray(0, offset);
}

const countNewlines = (b: Buffer) => {
	let n = 0;
	for (const byte of b) if (byte === 10) n++;
	return n;
};

/**
 * Head + tail of a saved output file, cut on line boundaries, with a marker between them.
 * Reads only the two ends, so a huge file is never loaded whole. Returns undefined if the file fits.
 */
export function headTailFromFile(path: string, totalLines: number, budget: number): string | undefined {
	const size = statSync(path).size;
	if (size <= budget) return undefined;
	const headBudget = Math.floor(budget / 3);
	const tailBudget = budget - headBudget;
	const fd = openSync(path, "r");
	try {
		let head = readRange(fd, 0, headBudget);
		const headNl = head.lastIndexOf(10);
		if (headNl >= headBudget / 2) head = head.subarray(0, headNl + 1);
		let tail = readRange(fd, size - tailBudget, tailBudget);
		const tailNl = tail.indexOf(10);
		if (tailNl !== -1 && tailNl < tailBudget / 2) tail = tail.subarray(tailNl + 1);
		const headLines = countNewlines(head);
		const tailLines = countNewlines(tail) + (tail.length && tail[tail.length - 1] !== 10 ? 1 : 0);
		const from = headLines + 1;
		const to = Math.max(from, totalLines - tailLines);
		const omitted = size - head.length - tail.length;
		const marker =
			`[... ${omitted} bytes omitted (lines ${from}-${to} of ${totalLines}). Full output: ${path}. ` +
			`Search it with grep -n PATTERN ${path}, or print a range with sed -n 'START,ENDp' ${path} ...]`;
		const headText = head.toString("utf8");
		return `${headText}${headText.endsWith("\n") ? "" : "\n"}${marker}\n${tail.toString("utf8")}`.replace(/\n+$/, "");
	} finally {
		closeSync(fd);
	}
}

export default function (pi: ExtensionAPI) {
	const defaulted = new Set<string>();

	pi.on("tool_call", async (event) => {
		if (event.toolName !== "bash") return;
		const input = event.input as { timeout?: number };
		if (input.timeout === undefined) {
			input.timeout = DEFAULT_TIMEOUT_S;
			defaulted.add(event.toolCallId);
		}
	});

	pi.on("tool_result", async (event) => {
		const first = event.content[0];
		const text = first?.type === "text" ? first.text : undefined;

		if (event.toolName === "bash") {
			const wasDefaulted = defaulted.delete(event.toolCallId);
			if (text === undefined) return;

			// The model was not told about the default, so say it when it fires.
			if (wasDefaulted && text.includes(`Command timed out after ${DEFAULT_TIMEOUT_S} seconds`)) {
				const note = `\n\n[A default timeout of ${DEFAULT_TIMEOUT_S}s applied. Pass a larger timeout (seconds), or use the process tool for long jobs.]`;
				return { content: [{ type: "text", text: text + note }, ...event.content.slice(1)], structuredContent: event.structuredContent };
			}

			const details = event.details as { truncation?: { truncated?: boolean; totalLines?: number; lastLinePartial?: boolean }; fullOutputPath?: string } | undefined;
			const t = details?.truncation;
			if (!t?.truncated || t.lastLinePartial || !details?.fullOutputPath || !t.totalLines) return;
			// pi's text is "<tail>\n\n[Showing lines ...]" plus an optional "\n\nCommand exited with code N".
			const markerAt = text.lastIndexOf("\n\n[Showing lines ");
			const markerEnd = markerAt === -1 ? -1 : text.indexOf("]", markerAt);
			if (markerEnd === -1) return;
			let body: string | undefined;
			try {
				body = headTailFromFile(details.fullOutputPath, t.totalLines, Buffer.byteLength(text.slice(0, markerAt))); // same size as pi's tail
			} catch {
				return; // keep pi's tail-only output if the file cannot be read
			}
			if (body === undefined) return;
			return {
				content: [{ type: "text", text: body + text.slice(markerEnd + 1) }, ...event.content.slice(1)],
				structuredContent: event.structuredContent,
			};
		}

		if (event.toolName === "edit" && !event.isError && text !== undefined) {
			const diff = (event.details as { diff?: string } | undefined)?.diff;
			if (!diff) return;
			const shown = diff.length > DIFF_MAX_CHARS ? `${diff.slice(0, DIFF_MAX_CHARS)}\n[... diff cut; read the file to see the rest]` : diff;
			return {
				content: [{ type: "text", text: `${text} Changed lines (- old, + new):\n${shown}` }, ...event.content.slice(1)],
				structuredContent: event.structuredContent,
			};
		}
	});
}
