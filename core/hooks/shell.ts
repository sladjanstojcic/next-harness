import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Resolve the nearest existing ancestor, including symlinks and macOS /var aliases. */
export function realPath(target: string): string {
  let existing = target;
  const rest: string[] = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) return target;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(fs.realpathSync.native(existing), ...rest);
}

export function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function shellWords(segment: string): string[] {
  return [...segment.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3] ?? "");
}

function expandHome(word: string): string {
  const home = os.homedir();
  if (word === "~" || word === "$HOME" || word === "${HOME}") return home;
  return word.replace(/^(~|\$HOME|\$\{HOME\})\//, `${home}/`);
}

const baseName = (word: string): string => word.split("/").at(-1) ?? word;
/** Whether a word runs the command: `$(rm`, `` `rm `` and `(rm` run `rm`, however the substitution is spaced. */
const runs = (word: string | undefined, command: string): boolean => baseName((word ?? "").replace(/^.*[(`]/, "")) === command;
const CLOSERS: Record<string, RegExp> = { "(": /\)+$/, "`": /`+$/ };
/**
 * Drops the `)` or backtick that closes what the command word opened, as in `$(rm -rf x)`. Only an opener nothing in the
 * word closes counts, so a path such as `/opt/tools (local)/rm` opens nothing and a literal name keeps every character.
 */
function closing(command = ""): (word: string) => string {
  const close = CLOSERS[/[(`](?=[^()`]*$)/.exec(command)?.[0] ?? ""];
  return (word) => (close ? word.replace(close, "") : word);
}
const notAPath = new Set(["", "{}", "\\;", ";", "+"]);
const isTarget = (word: string): boolean => !word.startsWith("-") && !notAPath.has(word);

function rmTargets(tokens: string[]): string[] {
  const rm = tokens.findIndex((word) => runs(word, "rm"));
  return rm < 0
    ? []
    : tokens
        .slice(rm + 1)
        .map(closing(tokens[rm]))
        .filter(isTarget);
}

function findStarts(tokens: string[]): string[] {
  const find = tokens.findIndex((word) => runs(word, "find"));
  const closed = closing(tokens[find]);
  const deletes = tokens.some((word, at) => closed(word) === "-delete" || (/^-exec(dir)?$/.test(word) && runs(tokens[at + 1], "rm")));
  if (find < 0 || !deletes) return [];
  const starts: string[] = [];
  for (const word of tokens.slice(find + 1).map(closed)) {
    if (!isTarget(word) || word === "(" || word === "!") break;
    starts.push(word);
  }
  return starts;
}

/** Bash's `$'…'`, where a backslash escapes the next character, so `\'` does not close it. */
const ANSI_C = "$'";
/** A delimiter bash reads whole: `<<E"OF"`, `<<E\\OF` and `$((1<<2))` do not match. */
const HEREDOC = /^<<(-?)[ \t]*\\?(["']?)([\w.-]+)\2(?=[\s;&|<>]|$)/;
/** Bash runs these on this machine before the remote command starts. */
const LOCAL_EXPANSION = /\$\(|`|[<>]\(/;

type Heredoc = { word: string; tabs: boolean; remote: boolean };

/** The end of the heredoc bodies that start after `from`, the newline after the last closing word, and whether each closed. */
function heredocEnd(text: string, from: number, heredocs: Heredoc[]): { end: number; closed: boolean } {
  let at = from;
  let closed = false;
  for (const { word, tabs } of heredocs) {
    closed = false;
    while (at < text.length && !closed) {
      const next = text.indexOf("\n", at + 1);
      const end = next < 0 ? text.length : next;
      const line = text.slice(at + 1, end).replace(/\r$/, "");
      at = end;
      closed = (tabs ? line.replace(/^\t+/, "") : line) === word;
    }
  }
  return { end: at, closed };
}

/** `;`, `|` or `&`, but not the `&` of a redirection such as `2>&1` or `&> log`. */
const SEPARATOR = /;|\||(?<!>)&(?!>)/;
const commandAt = (out: string): string => out.split(SEPARATOR).at(-1) ?? "";

/** Whether a command starts with one of the prefixes, word by word: "mm exec" takes `mm exec vm`, not `mm execute`. */
function isRemote(command: string, remote: readonly string[]): boolean {
  const words = shellWords(command);
  return remote.some((prefix) =>
    prefix
      .trim()
      .split(/\s+/)
      .every((word, at) => words[at] === word),
  );
}

/** The quote left open after a character: a closing quote ends it, and outside quotes a quote character opens one. */
function quoteAfter(char: string, quote: string): string {
  if (char === quote.at(-1)) return "";
  return !quote && (char === "'" || char === '"') ? char : quote;
}

/** Whether the text so far ends with `&&`, `||` or `|`, after which bash reads the next line as the same command. */
function goesOn(out: string): boolean {
  const end = out.trimEnd();
  return end.endsWith("&&") || end.endsWith("|");
}

/** Whether an unquoted `#` starts a word, and so a comment that bash drops up to the end of the line. */
const opensComment = (char: string, quote: string, out: string): boolean => !quote && char === "#" && /^$|[\s;&|(]/.test(out.at(-1) ?? "");

/** A character outside escapes and heredocs: the quote left open, the text it adds, and how many characters it takes. */
function plainStep(text: string, at: number, quote: string, out: string): { quote: string; out: string; length: number } {
  const char = text.charAt(at);
  if (!quote && char === "$" && text[at + 1] === "'") return { quote: ANSI_C, out: ANSI_C, length: 2 };
  if (opensComment(char, quote, out)) {
    const end = text.indexOf("\n", at);
    return { quote, out: "", length: (end < 0 ? text.length : end) - at };
  }
  const next = quoteAfter(char, quote);
  if (char !== "\n") return { quote: next, out: char, length: 1 };
  return { quote: next, out: next || goesOn(out) ? " " : " ;", length: 1 };
}

/**
 * The heredoc bodies after a line, as spaces. A line ending in a remote command keeps them in its segment only when
 * they closed and every `<<` on the line was the remote command's; otherwise they start a segment that is judged.
 */
function heredocBody(text: string, at: number, heredocs: Heredoc[], out: string, remote: readonly string[]): { body: string; end: number } {
  const { end, closed } = heredocEnd(text, at, heredocs);
  const body = text.slice(at, end).replaceAll("\n", " ");
  if (!isRemote(commandAt(out), remote)) return { body, end };
  if (closed && heredocs.every((heredoc) => heredoc.remote)) return { body: body.replace(new RegExp(SEPARATOR, "g"), " "), end };
  return { body: ` ;${body}`, end };
}

/**
 * The command on one line: a line break outside quotes and heredoc bodies, and not after `&&`, `||` or `|`, becomes ` ;`, the space so that a flag
 * ending the line still ends a word, and a quoted newline or a heredoc body stays, as spaces, in its segment.
 * Inside a quote opened by a `remote` command, or its heredoc body, `;`, `&` and `|` become spaces too, so the script stays with it.
 */
export function shellLines(text: string, remote: readonly string[] = []): string {
  let out = "";
  let quote = "";
  let quoteRemote = false;
  let heredocs: Heredoc[] = [];
  for (let at = 0; at < text.length; at++) {
    const char = text.charAt(at);
    const heredoc = quote || char !== "<" || text[at - 1] === "<" ? null : HEREDOC.exec(text.slice(at));
    const escapes = char === "\\" && quote !== "'";
    const continued = escapes ? /^\\\r?\n/.exec(text.slice(at)) : null;
    if (continued) {
      at += continued[0].length - 1;
    } else if (escapes) {
      out += text.slice(at, at + 2);
      at++;
    } else if (heredoc) {
      heredocs.push({ word: heredoc[3] ?? "", tabs: heredoc[1] === "-", remote: isRemote(commandAt(out), remote) });
      out += heredoc[0];
      at += heredoc[0].length - 1;
    } else if (char === "\n" && !quote && heredocs.length > 0) {
      const { body, end } = heredocBody(text, at, heredocs, out, remote);
      out += body;
      at = end - 1;
      heredocs = [];
    } else {
      const step = plainStep(text, at, quote, out);
      if (!quote && step.quote) quoteRemote = isRemote(commandAt(out), remote);
      out += quote && quoteRemote && SEPARATOR.test(char) ? " " : step.out;
      quote = step.quote;
      at += step.length - 1;
    }
  }
  return out;
}

/** Why a removal is denied: its target is outside the checkout, or relative after a `cd` the guard cannot read. */
export type Removal = "outside" | "unknown-folder";

/** `&&`, `||`, `;`, `|` or `&`, captured, but not the `&` of a redirection such as `2>&1` or `&> log`. */
const OPERATOR = /(&&|\|\||;|\||(?<!>)&(?!>))/;
/** `;` and `&` end a list of commands joined by `&&`, `||` and `|`; the first command of a list always runs. */
const ENDS_LIST = new Set([undefined, ";", "&"]);
/** A `cd` argument the guard reads without evaluating it; quotes, escapes, globs and expansions are not. */
const PLAIN = /^[\p{L}\p{N}_./@%+=:,-]*$/u;
const HOME_PREFIX = /^(~|\$HOME|\$\{HOME\})(?=\/|$)/;
/** A `cd` whose argument runs a command substitution, quoted or not: the guard reads its words unquoted and its folder as unknown. */
const CD_SUBSTITUTION = /^\s*cd\s.*(\$\(|`)/;

function cdFolder(word: string): string | null {
  if (word.startsWith("-") || !PLAIN.test(word.replace(HOME_PREFIX, ""))) return null;
  return expandHome(word);
}

/** The folder of the current command, the folder the next list starts in, and whether this list has a `cd`. */
type Folders = { folder: string | null; settled: string | null; moved: boolean };

/** The folder a command runs in, from the operator before it; `null` when a `cd` before it in its list may not have run. */
function enter(state: Folders, before: string | undefined): void {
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
function move(state: Folders, target: string | null, before: string | undefined, after: string | undefined): void {
  const piped = before === "|" || after === "|";
  state.folder = before === "||" || piped ? null : target;
  state.settled = ENDS_LIST.has(before) && !piped ? target : null;
  state.moved = true;
}

/** The folder a segment moves to: `undefined` when it does not move, `null` when the guard cannot read where. */
function movesTo(segment: string, folder: string | null): string | null | undefined {
  const [command, ...args] = segment.match(/(?:"[^"]*"|'[^']*'|[^\s"']|["'])+/g) ?? [];
  if (command === "pushd" || command === "popd") return null;
  if (command !== "cd") return undefined;
  if (args.length === 0) return os.homedir();
  const word = args.length === 1 ? cdFolder(args[0] ?? "") : null;
  if (word === null) return null;
  if (path.isAbsolute(word)) return word;
  return folder === null ? null : path.resolve(folder, word);
}

/** Whether a target is the client's scratch space: inside a temp folder, but not holding the checkout. */
const isScratch = (target: string, root: string, temps: string[]): boolean => temps.some((temp) => isInside(temp, target)) && !isInside(target, root);

/** Ported target inspection, not a shell interpreter; no command is executed. */
export function removesOutside(command: string, cwd: string, repositoryRoot: string, remote: readonly string[] = []): Removal | null {
  const root = realPath(repositoryRoot);
  const gitDir = path.join(root, ".git");
  const temps = [os.tmpdir(), "/tmp", "/private/tmp"].map(realPath);
  const state: Folders = { folder: cwd, settled: cwd, moved: false };
  const judge = (token: string, rootToo: boolean): Removal | null => {
    const word = expandHome(token);
    if (state.folder === null && !path.isAbsolute(word)) return "unknown-folder";
    const target = realPath(path.resolve(state.folder ?? "/", word));
    const guarded = temps.some((temp) => isInside(target, temp)) || isInside(gitDir, target) || (rootToo && target === root);
    return guarded || !(isInside(root, target) || isScratch(target, root, temps)) ? "outside" : null;
  };
  const parts = shellLines(command, remote).split(OPERATOR);
  for (let at = 0; at < parts.length; at += 2) {
    enter(state, parts[at - 1]);
    const segment = parts[at] ?? "";
    if (isRemote(segment, remote) && !LOCAL_EXPANSION.test(segment)) continue;
    const substituted = CD_SUBSTITUTION.test(segment);
    if (substituted) state.folder = null;
    const tokens = shellWords(substituted ? segment.replace(/["']/g, " ") : segment);
    const filtered = tokens.some((token) => ["-name", "-path", "-iname"].includes(token));
    const targets = [...rmTargets(tokens).map((token) => judge(token, true)), ...findStarts(tokens).map((token) => judge(token, !filtered))];
    const denied = targets.find((removal) => removal !== null);
    if (denied) return denied;
    const target = movesTo(segment.trim(), state.folder);
    if (target !== undefined) move(state, target, parts[at - 1], parts[at + 1]);
  }
  return null;
}
