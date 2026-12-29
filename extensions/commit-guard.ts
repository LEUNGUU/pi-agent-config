// commit-guard: secret-scan every `git commit` the agent runs, before it runs.
//
// Why an extension instead of a git hook: pi commits in many repos, and a hook
// has to be installed per repo (core.hooksPath is taken by Code Defender on
// corp machines). This catches the agent's commits in any repo, and the scan is
// code, not a prompt rule the model can forget. Manual commits in a terminal
// are not covered.
//
// Mechanism: tool_call on bash. lib/commit-guard/commits.ts finds each
// `git commit` in the command, its folder, and what it takes. scan.ts makes a
// copy of the repo's index, repeats the command's own `git add`s on it (they
// haven't run yet when the call is checked), and runs gitleaks on the result.
// The repo itself is never changed. Findings block the call and are reported
// with file, line and rule, secrets redacted. Whatever can't be scanned is
// blocked too: a missing gitleaks, a commit over ssh or inside `sh -c`, a repo
// path with variables. Never commit unscanned.
//
// Both files are copies of the Pi Roam plugin's (pi-commit-guard, where their
// tests are): change them there first.
//
// False positive: allow it with a `gitleaks:allow` comment on the line or a
// fingerprint in the repo's .gitleaksignore — never by skipping the scan.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Commit, findCommits, mayCommit, Refused } from "../lib/commit-guard/commits.ts";
import { CLEAN, LEAKS, scanScript } from "../lib/commit-guard/scan.ts";

type Finding = { File: string; StartLine: number; RuleID: string };

export default function (pi: ExtensionAPI) {
	/** Scans what the commit will hold; findings, or why it couldn't be scanned. */
	async function scan(commit: Commit, cwd: string): Promise<Finding[] | string> {
		const res = await pi.exec("sh", ["-c", scanScript(commit)], { cwd, timeout: 60_000 });
		if (res.code === CLEAN && !res.killed) return [];
		if (res.code !== LEAKS) return res.killed ? "the scan took too long" : res.stderr.trim().split("\n").at(-1) || `exit ${res.code}`;
		return JSON.parse(res.stdout) as Finding[];
	}

	pi.on("tool_call", async (event, ctx) => {
		if (event.toolName !== "bash") return undefined;
		const command = (event.input as { command?: unknown }).command;
		if (typeof command !== "string" || !mayCommit(command)) return undefined;
		try {
			for (const commit of findCommits(command)) {
				const findings = await scan(commit, ctx.cwd);
				if (typeof findings === "string")
					return { block: true, reason: `commit-guard: ${findings}. The commit was blocked: it could not be scanned.` };
				if (findings.length === 0) continue;
				const list = findings.map((f) => `  ${f.File}:${f.StartLine}  ${f.RuleID}`).join("\n");
				if (ctx.hasUI) ctx.ui.notify(`commit-guard: blocked a commit (${findings.length} finding(s))`, "warning");
				return {
					block: true,
					reason: `commit-guard: gitleaks found ${findings.length} possible secret(s) in what would be committed:\n${list}\nNothing was committed. Remove them (use an env var or !cat indirection). If one is a false positive, ask the user before allowing it via a gitleaks:allow comment or .gitleaksignore.`,
				};
			}
		} catch (error) {
			// Anything unexpected blocks too: never commit unscanned.
			const why = error instanceof Error ? error.message : String(error);
			return { block: true, reason: `commit-guard: ${error instanceof Refused ? why : `the scan failed (${why})`}` };
		}
		return undefined;
	});
}
