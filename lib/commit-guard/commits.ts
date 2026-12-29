// Which `git commit`s a shell command runs: where, and what each will commit. Reads the command's text only; whatever
// it can't be sure about is refused with a reason (`Refused`), never passed as "no commit".

/** `git add` before the commit in the same command: its arguments, run in `dirs`. */
export type Add = { readonly dirs: readonly string[]; readonly args: readonly string[] };

export type Commit = {
	/** The `cd`s (and `git -C`s) to follow, in order, from the folder the command starts in. */
	readonly dirs: readonly string[];
	/** It also takes changes of tracked files that aren't staged (`-a`, paths). */
	readonly tracked: boolean;
	/** The `git add`s that run before it. */
	readonly adds: readonly Add[];
};

/** A command that can't be checked: `message` tells the agent what to do instead. */
export class Refused extends Error {}

/** A cheap first look: false means there is nothing to check. */
export function mayCommit(command: string): boolean {
	return /\bgit\b[\s\S]*\bcommit\b/.test(command);
}

const SSH = "commits over ssh can't be scanned here. Commit in the local checkout, then sync the commit to the remote.";
const NESTED = "a git commit inside another shell (sh -c, eval) can't be scanned. Run git commit directly.";
const OTHER_REPO =
	"--git-dir, --work-tree and GIT_DIR can't be scanned. Use cd or git -C with the repository's folder.";
const VARIABLE = "the repository's folder must be a literal path in cd and git -C (no variables or substitutions).";

/** Words that may stand before a command's name. */
const BEFORE = new Set(
	"command builtin env exec nohup time timeout sudo xargs then do else elif if while until ! {".split(" "),
);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish", "eval"]);
/** `git`'s and `git commit`'s options whose value is the next word. */
const GIT_VALUES = new Set(["-c", "--namespace", "--config-env", "--exec-path"]);
const COMMIT_VALUES = new Set(
	"-m -F -C -c -t --message --file --author --date --template --reuse-message --reedit-message --fixup --squash --trailer --cleanup --pathspec-from-file".split(
		" ",
	),
);

export function findCommits(command: string): Commit[] {
	const commits: Commit[] = [];
	const adds: Add[] = [];
	const outer: string[][] = [];
	let dirs: string[] = [];
	for (const part of split(command)) {
		if (part === "(") outer.push([...dirs]);
		else if (part === ")") dirs = outer.pop() ?? dirs;
		else {
			const { words, body } = part;
			const at = words.findIndex((word) => !isBefore(word));
			const name = words[at]?.split("/").at(-1);
			const args = words.slice(at + 1);
			if (name === "cd" || name === "pushd") {
				dirs = [...dirs, args.find((arg) => !/^-[LPe]+$|^--$/.test(arg)) ?? "~"];
			} else if (name === "ssh" || (name !== undefined && SHELLS.has(name))) {
				if (mayCommit([...args, body].join(" "))) throw new Refused(name === "ssh" ? SSH : NESTED);
			} else if (name === "git") {
				const git = readGit(args);
				const there = [...dirs, ...git.dirs];
				if (git.verb === "add" || git.verb === "stage") adds.push({ dirs: there, args: git.args });
				if (git.verb !== "commit") continue;
				if (git.elsewhere || words.slice(0, at).some((word) => /^GIT_(DIR|WORK_TREE|INDEX_FILE)=/.test(word)))
					throw new Refused(OTHER_REPO);
				if (there.some((dir) => /[$`]/.test(dir) || dir === "-")) throw new Refused(VARIABLE);
				commits.push({ dirs: there, tracked: takesTracked(git.args), adds: [...adds] });
			}
		}
	}
	return commits;
}

/** An assignment, a wrapper such as `sudo`, or a wrapper's flag or number. */
function isBefore(word: string): boolean {
	return BEFORE.has(word) || /^\w+=/.test(word) || /^-/.test(word) || /^\d+[smh]?$/.test(word);
}

/** `git`'s own options, its verb, and the verb's arguments. */
function readGit(words: readonly string[]) {
	const dirs: string[] = [];
	let elsewhere = false;
	let i = 0;
	for (; i < words.length && words[i]!.startsWith("-"); i++) {
		const word = words[i]!;
		if (word === "-C") dirs.push(words[++i] ?? "");
		else if (/^--(git-dir|work-tree)/.test(word)) {
			elsewhere = true;
			if (!word.includes("=")) i++;
		} else if (GIT_VALUES.has(word)) i++;
	}
	return { dirs, elsewhere, verb: words[i], args: words.slice(i + 1) };
}

/** Whether `git commit` with `args` takes more than the index: `-a`, `-i`, `-o`, `-p`, or paths. */
function takesTracked(args: readonly string[]): boolean {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i]!;
		if (/^--(all|include|only|patch|interactive|pathspec-from-file)\b/.test(arg)) return true;
		if (/^-[a-zA-Z]/.test(arg)) {
			// Bundled flags (`-am`): up to the first that takes a value, which is the rest or the next word.
			const flags = /^-([^mFCct]*)([mFCct]?)(.*)$/s.exec(arg)!;
			if (/[aiop]/.test(flags[1]!)) return true;
			if (flags[2] !== "" && flags[3] === "") i++;
		} else if (COMMIT_VALUES.has(arg)) i++;
		else if (!arg.startsWith("-") || arg === "--") return true;
	}
	return false;
}

/** One simple command: its words without quotes and redirections, and the text of its here-documents. */
type Simple = { readonly words: readonly string[]; readonly body: string };

/** The simple commands of a shell command and the parentheses around them, in order. */
function split(command: string): (Simple | "(" | ")")[] {
	// Here-documents first: their text is data, and its quotes would confuse the reading of the rest.
	const bodies: string[] = [];
	const text = command
		.replace(/\\\r?\n/g, " ")
		.replace(
			/(?<!<)<<(?!<)-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n([\s\S]*?)(?:^[ \t]*\2(?=[ \t]*(?:\n|\)|$)))/gm,
			(_all, _quote, _word, rest: string, body: string) => ` \u0001${bodies.push(body) - 1} ${rest}\n`,
		);
	const parts: (Simple | "(" | ")")[] = [];
	let words: string[] = [];
	let body = "";
	let word: string | undefined;
	let skipNext = false; // the word after a redirection is a file
	const endWord = () => {
		if (word === undefined) return;
		if (word.startsWith("\u0001")) body += bodies[Number(word.slice(1))] ?? "";
		else if (skipNext) skipNext = false;
		else words.push(word);
		word = undefined;
	};
	const end = () => {
		endWord();
		if (words.length > 0) parts.push({ words, body });
		words = [];
		body = "";
		skipNext = false;
	};
	for (let i = 0; i < text.length; i++) {
		const c = text[i]!;
		if (c === "'" || c === '"' || c === "`" || (c === "$" && text[i + 1] === "(")) {
			const close = closing(text, i);
			word = (word ?? "") + (c === "'" || c === '"' ? text.slice(i + 1, close) : text.slice(i, close + 1));
			i = close;
		} else if (c === "\\") word = (word ?? "") + (text[++i] ?? "");
		else if (c === "#" && word === undefined) {
			const line = text.indexOf("\n", i);
			i = (line === -1 ? text.length : line) - 1;
		} else if (c === ">" || c === "<" || (c === "&" && text[i + 1] === ">")) {
			if (word !== undefined && /^\d+$/.test(word)) word = undefined;
			endWord();
			while (/[<>&|]/.test(text[i + 1] ?? "")) i++;
			skipNext = true;
		} else if (c === ";" || c === "|" || c === "&" || c === "\n") end();
		else if (c === "(" || c === ")") {
			end();
			parts.push(c);
		} else if (/\s/.test(c)) endWord();
		else word = (word ?? "") + c;
	}
	end();
	return parts;
}

/** The index of what closes the quote or substitution opening at `start`. */
function closing(text: string, start: number): number {
	if (text[start] === "$") return closingFrom(text, start + 2, ")");
	return closingFrom(text, start + 1, text[start]!, text[start - 1] === "$");
}

/** The index of `close` at or after `from`, past what is quoted, escaped or nested; `ansi`: a `$'...'` quote. */
function closingFrom(text: string, from: number, close: string, ansi = false): number {
	for (let i = from; i < text.length; i++) {
		const c = text[i]!;
		if (c === close) return i;
		if (close === "'" && !ansi) continue;
		if (c === "\\") i++;
		else if (close === "'") continue;
		else if (c === "$" && text[i + 1] === "(") i = closing(text, i);
		else if (close === ")" && (c === "'" || c === '"' || c === "`")) i = closing(text, i);
		else if (close === ")" && c === "(") i = closingFrom(text, i + 1, ")");
	}
	throw new Refused("the command's quotes couldn't be read. Run git commit on its own, with a simple message.");
}
