import os from "node:os";
import path from "node:path";

export function expandHome(word: string): string {
  const home = os.homedir();
  if (word === "~" || word === "$HOME" || word === "${HOME}") return home;
  return word.replace(/^(~|\$HOME|\$\{HOME\})\//, `${home}/`);
}

/** `;` and `&` end a list of commands joined by `&&`, `||` and `|`; the first command of a list always runs. */
const ENDS_LIST = new Set([undefined, ";", "&"]);
/** A `cd` argument the guard reads without evaluating it; quotes, escapes, globs and expansions are not. */
const PLAIN = /^[\p{L}\p{N}_./@%+=:,-]*$/u;
const HOME_PREFIX = /^(~|\$HOME|\$\{HOME\})(?=\/|$)/;

function cdFolder(word: string): string | null {
  if (word.startsWith("-") || !PLAIN.test(word.replace(HOME_PREFIX, ""))) return null;
  return expandHome(word);
}

/** The folder of the current command, the folder the next list starts in, and whether this list has a `cd`. */
export type Folders = { folder: string | null; settled: string | null; moved: boolean };

/** The folder a command runs in, from the operator before it; `null` when a `cd` before it in its list may not have run. */
export function enter(state: Folders, before: string | undefined): void {
  if (ENDS_LIST.has(before)) {
    if (before === "&" && state.moved) state.settled = null;
    [state.folder, state.moved] = [state.settled, false];
  } else if (state.moved && before !== "&&") {
    state.folder = null;
  }
}

/**
 * A `cd` to `target`: the commands joined to it by `&&` run there, and so does the next list when the `cd` starts its
 * list. A `cd` the shell may skip, or runs in a pipe's subshell, leaves the folder unknown.
 */
export function move(state: Folders, target: string | null, before: string | undefined, after: string | undefined): void {
  const piped = before === "|" || after === "|";
  state.folder = before === "||" || piped ? null : target;
  state.settled = ENDS_LIST.has(before) && !piped ? target : null;
  state.moved = true;
}

/** The folder a segment moves to: `undefined` when it does not move, `null` when the guard cannot read where. */
export function movesTo(segment: string, folder: string | null): string | null | undefined {
  const [command, ...args] = segment.match(/(?:"[^"]*"|'[^']*'|[^\s"']|["'])+/g) ?? [];
  if (command === "pushd" || command === "popd") return null;
  if (command !== "cd") return undefined;
  if (args.length === 0) return os.homedir();
  const word = args.length === 1 ? cdFolder(args[0] ?? "") : null;
  if (word === null) return null;
  if (path.isAbsolute(word)) return word;
  return folder === null ? null : path.resolve(folder, word);
}
