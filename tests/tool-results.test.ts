import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { headTailFromFile } from "../extensions/tool-results.ts";

const lines = ["Compiling...", "FIRST ERROR"];
for (let i = 1; i <= 2500; i++) lines.push(`  compiling module_${i}.py ... ok`);
lines.push("LAST ERROR", "BUILD FAILED");
const log = `${lines.join("\n")}\n`;

test("keeps the first and the last error, cut on whole lines", () => {
	const dir = mkdtempSync(join(tmpdir(), "tool-results-"));
	try {
		const path = join(dir, "out.log");
		writeFileSync(path, log);
		const out = headTailFromFile(path, lines.length, 12_000)!;
		assert.ok(out.startsWith("Compiling...\nFIRST ERROR\n"));
		assert.ok(out.endsWith("LAST ERROR\nBUILD FAILED"));
		assert.ok(Buffer.byteLength(out) < 12_000 + 400); // budget plus the marker
		const marker = out.split("\n").find((l) => l.startsWith("[... "))!;
		const [, from, to] = marker.match(/lines (\d+)-(\d+) of 2504/)!.map(Number);
		const kept = out.split("\n").filter((l) => !l.startsWith("[... "));
		assert.equal(kept.length, lines.length - (to - from + 1)); // marker line numbers match what was cut
		assert.equal(kept[from - 2], lines[from - 2]); // last head line
		assert.equal(kept[from - 1], lines[to]); // first tail line
		assert.equal(headTailFromFile(path, lines.length, log.length), undefined); // fits: no change
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
