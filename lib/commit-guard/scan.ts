// The shell script that scans what a commit will hold, on the machine the agent works on. It works on a copy of the
// repository's index, with new objects in a temporary folder, so the repository itself is never changed.

import { type Commit, Refused } from "./commits.ts";

/** The script's exit codes; any other is a scan that failed. */
export const CLEAN = 0;
export const LEAKS = 10;

/** The script for `commit`: exits `CLEAN`, or `LEAKS` with gitleaks' JSON report on stdout, or says why on stderr. */
export function scanScript({ dirs, tracked, adds }: Commit): string {
	const replay = adds.map(
		({ dirs: from, args }) =>
			`(${follow(from)} && at=$(git rev-parse --show-toplevel) && { [ "$at" != "$root" ] || git add ${addArgs(args)}; }) >&2 || fail "git add couldn't be repeated for the scan. Run git add first, then git commit in a separate call"`,
	);
	return `
fail() { echo "$1" >&2; exit 2; }
command -v gitleaks >/dev/null 2>&1 || fail "gitleaks is not installed on this machine (macOS: brew install gitleaks)"
start=$(pwd)
${follow(dirs)} || fail "the repository's folder can't be opened"
root=$(git rev-parse --show-toplevel) || fail "this is not a git repository yet. Create it in a separate call before committing"
cd "$root" || fail "the repository's folder can't be opened"
tmp=$(mktemp -d) || fail "no temporary folder"
trap 'rm -rf "$tmp"' EXIT
index=$(git rev-parse --git-path index) && objects=$(cd "$(git rev-parse --git-path objects)" && pwd) || fail "the repository can't be read"
if [ -f "$index" ]; then cp "$index" "$tmp/index" || fail "the index can't be read"; fi
mkdir "$tmp/objects" || fail "no temporary folder"
export GIT_INDEX_FILE="$tmp/index" GIT_OBJECT_DIRECTORY="$tmp/objects" GIT_ALTERNATE_OBJECT_DIRECTORIES="$objects"
${replay.join("\n")}
${tracked ? 'git add -u >&2 || fail "changed files can\'t be read"' : ""}
gitleaks git --staged --no-banner --redact --exit-code ${LEAKS} --report-format json --report-path - .
`;
}

/** `cd`s from the folder the command starts in. */
function follow(dirs: readonly string[]): string {
	return ['cd "$start"', ...dirs.map((dir) => `cd -- ${quoted(dir)}`)].join(" && ");
}

/** A `git add`'s arguments; everything when they can't be repeated as they are (variables, choosing by hand). */
function addArgs(args: readonly string[]): string {
	const unsure = args.some((arg) => /[$`{]/.test(arg) || /^(-[a-zA-Z]*[pie]|--(patch|interactive|edit))/.test(arg));
	if (unsure && args.some((arg) => /^(-[a-zA-Z]*f|--force)/.test(arg)))
		throw new Refused(
			"this git add -f can't be repeated for the scan. Run it first, then git commit in a separate call.",
		);
	return unsure ? "-A" : args.map(quoted).join(" ");
}

/** `text` as one shell word; a leading `~/` is still the home folder. */
function quoted(text: string): string {
	if (text === "~") return '"$HOME"';
	if (text.startsWith("~/")) return `"$HOME"/${quoted(text.slice(2))}`;
	return `'${text.replaceAll("'", "'\\''")}'`;
}
