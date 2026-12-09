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
const HEREDOC = /^<<(-?)[ \t]*\\?(["']?)([\w.-]+)\2/;

/** The end of the heredoc bodies that start after `from`: the index of the newline after the last closing word. */
function heredocEnd(text: string, from: number, heredocs: { word: string; tabs: boolean }[]): number {
  let at = from;
  for (const { word, tabs } of heredocs) {
    while (at < text.length) {
      const next = text.indexOf("\n", at + 1);
      const end = next < 0 ? text.length : next;
      const line = text.slice(at + 1, end).replace(/\r$/, "");
      at = end;
      if ((tabs ? line.replace(/^\t+/, "") : line) === word) break;
    }
  }
  return at;
}

const SEPARATOR = /[;&|]/;
const commandAt = (out: string): string => out.split(SEPARATOR).at(-1) ?? "";

/** Whether a command starts with one of the prefixes, word by word: "mm exec" takes `mm exec vm`, not `mm execute`. */
export function isRemote(command: string, remote: readonly string[]): boolean {
  const words = shellWords(command);
  return remote.some((prefix) =>
    prefix
      .trim()
      .split(/\s+/)
      .every((word, at) => words[at] === word),
  );
}

/** A character outside escapes and heredocs: the quote left open, the text it adds, and how many characters it takes. */
function plainStep(text: string, at: number, quote: string): { quote: string; out: string; length: number } {
  const char = text.charAt(at);
  if (!quote && char === "$" && text[at + 1] === "'") return { quote: ANSI_C, out: ANSI_C, length: 2 };
  const next = char === quote.at(-1) ? "" : !quote && (char === "'" || char === '"') ? char : quote;
  return { quote: next, out: char === "\n" ? (next ? " " : " ;") : char, length: 1 };
}

/**
 * The command on one line: a line break outside quotes and heredoc bodies becomes ` ;`, the space so that a flag
 * ending the line still ends a word, and a quoted newline or a heredoc body stays, as spaces, in its segment.
 * Inside a quote or a heredoc body of a `remote` command, `;`, `&` and `|` become spaces too, so the script stays with it.
 */
export function shellLines(text: string, remote: readonly string[] = []): string {
  let out = "";
  let quote = "";
  let heredocs: { word: string; tabs: boolean }[] = [];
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
      heredocs.push({ word: heredoc[3] ?? "", tabs: heredoc[1] === "-" });
      out += heredoc[0];
      at += heredoc[0].length - 1;
    } else if (char === "\n" && !quote && heredocs.length > 0) {
      const end = heredocEnd(text, at, heredocs);
      const body = text.slice(at, end).replaceAll("\n", " ");
      out += isRemote(commandAt(out), remote) ? body.replace(new RegExp(SEPARATOR, "g"), " ") : body;
      at = end - 1;
      heredocs = [];
    } else {
      const step = plainStep(text, at, quote);
      out += quote && SEPARATOR.test(char) && isRemote(commandAt(out), remote) ? " " : step.out;
      quote = step.quote;
      at += step.length - 1;
    }
  }
  return out;
}

/** Ported target inspection, not a shell interpreter; no command is executed. */
export function removesOutside(command: string, cwd: string, repositoryRoot: string, remote: readonly string[] = []): boolean {
  const root = realPath(repositoryRoot);
  const gitDir = path.join(root, ".git");
  const resolve = (token: string): string => realPath(path.resolve(cwd, expandHome(token)));
  const reaches = (target: string): boolean => !isInside(root, target) || isInside(gitDir, target);
  for (const segment of shellLines(command, remote).split(/[;&|]+/)) {
    if (isRemote(segment, remote)) continue;
    const tokens = shellWords(segment);
    if (rmTargets(tokens).some((token) => reaches(resolve(token)) || resolve(token) === root)) return true;
    const filtered = tokens.some((token) => ["-name", "-path", "-iname"].includes(token));
    if (findStarts(tokens).some((token) => reaches(resolve(token)) || (!filtered && resolve(token) === root))) return true;
  }
  return false;
}
