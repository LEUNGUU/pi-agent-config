// The extension on a real repository with the real gitleaks. How commands are read and scanned is tested in the
// Pi Roam plugin (pi-commit-guard), which lib/commit-guard/ is copied from.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import commitGuard from "../extensions/commit-guard.ts";

test("scans what git add in the same command takes, and blocks what it can't scan", async () => {
	const cwd = mkdtempSync(join(tmpdir(), "commit-guard-"));
	try {
		execFileSync("git", ["init", "-q"], { cwd });
		let onCall: any;
		commitGuard({
			on: (_event: string, handler: unknown) => {
				onCall = handler;
			},
			exec: async (command: string, args: string[], options: { cwd: string }) => {
				const { status, stdout, stderr } = spawnSync(command, args, { cwd: options.cwd, encoding: "utf8" });
				return { code: status, stdout, stderr, killed: false };
			},
		} as any);
		const call = (command: string) => onCall({ toolName: "bash", input: { command } }, { cwd, hasUI: false });

		writeFileSync(join(cwd, "a.txt"), "fine\n");
		assert.equal(await call("git add . && git commit -m x"), undefined);
		assert.equal(await call("git status"), undefined);

		const token = `ghp_${randomBytes(27).toString("base64").replace(/[+/]/g, "x")}`;
		writeFileSync(join(cwd, "a.txt"), `token = "${token}"\n`);
		const found = await call("git add . && git commit -m x");
		assert.equal(found.block, true);
		assert.match(found.reason, /a\.txt:1 {2}github-pat/);
		assert.ok(!found.reason.includes(token));

		assert.match((await call('cd "$REPO" && git commit -m x')).reason, /literal path/);
		assert.match((await call("ssh host 'git commit -m x'")).reason, /over ssh/);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});
