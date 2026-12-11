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
const notAPath = new Set(["{}", "\\;", ";", "+"]);
const isTarget = (word: string): boolean => !word.startsWith("-") && !notAPath.has(word);

function rmTargets(tokens: string[]): string[] {
  const rm = tokens.findIndex((word) => baseName(word) === "rm");
  return rm < 0 ? [] : tokens.slice(rm + 1).filter(isTarget);
}

function findStarts(tokens: string[]): string[] {
  const find = tokens.findIndex((word) => baseName(word) === "find");
  const deletes = tokens.includes("-delete") || tokens.some((word, at) => /^-exec(dir)?$/.test(word) && baseName(tokens[at + 1] ?? "") === "rm");
  if (find < 0 || !deletes) return [];
  const starts: string[] = [];
  for (const word of tokens.slice(find + 1)) {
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

/** A character outside escapes and heredocs: the quote left open, the text it adds, and how many characters it takes. */
function plainStep(text: string, at: number, quote: string): { quote: string; out: string; length: number } {
  const char = text.charAt(at);
  if (!quote && char === "$" && text[at + 1] === "'") return { quote: ANSI_C, out: ANSI_C, length: 2 };
  const next = quoteAfter(char, quote);
  const newline = next ? " " : " ;";
  return { quote: next, out: char === "\n" ? newline : char, length: 1 };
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
 * The command on one line: a line break outside quotes and heredoc bodies becomes ` ;`, the space so that a flag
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
      const step = plainStep(text, at, quote);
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
/** After these the shell may run the next command in another folder: a skipped `cd`, or a subshell's. */
const FORKS = new Set(["||", "|", "&"]);
/** A `cd` argument the guard reads without evaluating it; quotes, escapes, globs and expansions are not. */
const PLAIN = /^[\p{L}\p{N}_./@%+=:,-]*$/u;
const DOUBLE_QUOTED = /^"([^"$`\\]+)"$/;
const HOME_PREFIX = /^(~|\$HOME|\$\{HOME\})(?=\/|$)/;

function cdFolder(word: string): string | null {
  const quoted = DOUBLE_QUOTED.exec(word)?.[1];
  if (quoted !== undefined) return quoted;
  if (word.startsWith("-") || !PLAIN.test(word.replace(HOME_PREFIX, ""))) return null;
  return expandHome(word);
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

/**
 * Whether a target is the client's scratch space: strictly inside a temp folder, but neither a temp folder nor one
 * that holds a temp folder or the checkout.
 */
function isScratch(target: string, root: string): boolean {
  const temps = [os.tmpdir(), "/tmp", "/private/tmp"].map(realPath);
  const holds = (inner: string): boolean => isInside(target, inner);
  return temps.some((temp) => isInside(temp, target)) && !temps.some(holds) && !holds(root);
}

/** Ported target inspection, not a shell interpreter; no command is executed. */
export function removesOutside(command: string, cwd: string, repositoryRoot: string, remote: readonly string[] = []): Removal | null {
  const root = realPath(repositoryRoot);
  const gitDir = path.join(root, ".git");
  let folder: string | null = cwd;
  let changed = false;
  const judge = (token: string, rootToo: boolean): Removal | null => {
    const word = expandHome(token);
    if (folder === null && !path.isAbsolute(word)) return "unknown-folder";
    const target = realPath(path.resolve(folder ?? "/", word));
    const outside = (!isInside(root, target) && !isScratch(target, root)) || isInside(gitDir, target);
    return outside || (rootToo && target === root) ? "outside" : null;
  };
  const parts = shellLines(command, remote).split(OPERATOR);
  for (let at = 0; at < parts.length; at += 2) {
    if (changed && FORKS.has(parts[at - 1] ?? "")) folder = null;
    const segment = parts[at] ?? "";
    if (isRemote(segment, remote) && !LOCAL_EXPANSION.test(segment)) continue;
    const tokens = shellWords(segment);
    const filtered = tokens.some((token) => ["-name", "-path", "-iname"].includes(token));
    const targets = [...rmTargets(tokens).map((token) => judge(token, true)), ...findStarts(tokens).map((token) => judge(token, !filtered))];
    const denied = targets.find((removal) => removal !== null);
    if (denied) return denied;
    const moved = movesTo(segment.trim(), folder);
    if (moved !== undefined) [folder, changed] = [moved, true];
  }
  return null;
}
