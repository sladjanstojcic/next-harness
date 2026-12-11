import fs from "node:fs";
import path from "node:path";
import { isWorkspaceFolder } from "../../../config.ts";
import { guideName, readGuide } from "./guides.ts";
import { resolveHarness } from "../../path-check.ts";
import { writer, type Step } from "../files.ts";

export const BLOCK_START = "<!-- harness:start — written by `node tooling/harness/cli.ts init`; edit outside this block -->";
export const BLOCK_END = "<!-- harness:end -->";

const AGENTS = "AGENTS.md";
const CLAUDE = "CLAUDE.md";
const IMPORT = "@AGENTS.md";
const IMPORT_TOKEN = /(?:^|\s)@(?:\.\/)?AGENTS\.md(?=\s|$)/m;
/** Codex's default project_doc_max_bytes: it reads no further into the project's instruction files. */
const CODEX_LIMIT = 32 * 1024;

/** Said once above several guide pairs, whose trees and paths are written from the workspace folder. */
const PER_WORKSPACE = "Each pair of sections below is about the workspaces its headings name; the paths in it start at each of those folders.";

/** The supabase guide's line under `localDatabaseReset: "user"`, where the guards deny the local reset. */
const FRESH_DATABASE = /^- Need a fresh local database → .*$/m;
const USER_RESETS =
  "- Need a new migration on the local database → apply it with `supabase migration up`. Only the user resets the local database: `supabase db reset` and `supabase stop --no-backup` are denied.";

/** One guide pair per guide the configured workspaces use; with several, the headings name the workspaces each pair is about. */
export function harnessBlock(root: string): string {
  const harness = resolveHarness(root);
  const entries = harness.config.workspaces;
  const groups = new Map<string, { shape: string; paths: string[] }>();
  for (const entry of entries) {
    // A next-modules entry takes its layout from the folders it covers; a `/*` entry covering none uses src/.
    const covered = harness.workspaces.find((workspace) => isWorkspaceFolder(entry, workspace.path));
    const name = guideName({ shape: entry.shape, ...(covered?.sourceRoot === undefined ? {} : { sourceRoot: covered.sourceRoot }) });
    const where = entry.path.replace(/^\.\/?$/, "") === "" ? "." : entry.path;
    const group = groups.get(name) ?? { shape: entry.shape, paths: [] };
    groups.set(name, { ...group, paths: [...group.paths, where] });
  }
  const pairs = [...groups].map(([name, { shape, paths }]) => {
    const guide = harness.config.localDatabaseReset === "user" ? readGuide(name).replace(FRESH_DATABASE, USER_RESETS) : readGuide(name);
    if (entries.length === 1) return guide;
    const where = paths.join(", ");
    return guide
      .replace(/^## Architecture and why$/m, `## Architecture and why: ${where} (${shape})`)
      .replace(/^## Where code goes$/m, `## Where code goes: ${where}`);
  });
  return [BLOCK_START, ...(entries.length === 1 ? [] : [PER_WORKSPACE]), ...pairs, readGuide("common"), BLOCK_END].join("\n\n");
}

/** The block's character range, both markers included; a marker counts only at the start of a line outside a code fence. */
export function blockIn(text: string): { start: number; end: number } | "none" | "broken" {
  const starts: number[] = [];
  const ends: number[] = [];
  let fence: string | undefined;
  let offset = 0;
  for (const line of text.split("\n")) {
    const opener = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (opener !== undefined && (fence === undefined || (opener[0] === fence[0] && opener.length >= fence.length))) {
      fence = fence === undefined ? opener : undefined;
    } else if (fence === undefined && line.startsWith("<!-- harness:start")) starts.push(offset);
    else if (fence === undefined && line.startsWith(BLOCK_END)) ends.push(offset + BLOCK_END.length);
    offset += line.length + 1;
  }
  if (starts.length === 0 && ends.length === 0) return "none";
  const [start] = starts;
  const [end] = ends;
  if (starts.length !== 1 || ends.length !== 1 || start === undefined || end === undefined || end < start) return "broken";
  return { start, end };
}

/** Whether two blocks say the same: a project's own Prettier may rewrap lines or reindent lists inside the block. */
export function sameBlock(a: string, b: string): boolean {
  const words = (text: string): string => text.replace(/\s+/g, " ").trim();
  return words(a) === words(b);
}

/** A file's text, undefined when it is absent, or why it cannot be read. */
function readFile(file: string): string | undefined | { problem: string } {
  try {
    if (!fs.existsSync(file)) return undefined;
    if (!fs.statSync(file).isFile()) return { problem: "is not a file; make it one and rerun init" };
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    const reason = error instanceof Error ? ((error as NodeJS.ErrnoException).code ?? error.message) : String(error);
    return { problem: `${path.basename(file)} cannot be read (${reason}); make it readable and rerun init` };
  }
}

/** Whether only blank lines stand above the block: an agent reads the harness rules first, and Codex stops at 32 KiB. */
export function blockOnTop(text: string, range: { start: number }): boolean {
  return text.slice(0, range.start).trim() === "";
}

const LEADING_BLANK_LINES = /^(?:[ \t]*\r?\n)+/;

/** The user's text without the block, its two parts one blank line apart. */
function ownText(text: string, range: { start: number; end: number }, eol: string): string {
  const parts = [text.slice(0, range.start).trimEnd(), text.slice(range.end).replace(LEADING_BLANK_LINES, "")];
  return parts.filter((part) => part !== "").join(`${eol}${eol}`);
}

/** The text AGENTS.md holds after the step, or why init leaves it alone and the size it keeps, when known. */
function nextAgents(root: string): { before: string; after: string; range: ReturnType<typeof blockIn> } | { problem: string; bytes?: number } {
  const read = readFile(path.join(root, AGENTS));
  if (typeof read === "object") return read;
  const before = read ?? "";
  const eol = before.includes("\r\n") ? "\r\n" : "\n";
  const block = harnessBlock(root).replaceAll("\n", eol);
  if (before === "") return { before, after: `${block}${eol}`, range: "none" };
  const range = blockIn(before);
  if (range === "broken") {
    const problem = "holds harness markers that do not form one block; remove the stray marker and rerun init";
    return { problem, bytes: Buffer.byteLength(before) };
  }
  if (range !== "none" && blockOnTop(before, range)) {
    if (sameBlock(before.slice(range.start, range.end), block)) return { before, after: before, range };
    return { before, after: `${before.slice(0, range.start)}${block}${before.slice(range.end)}`, range };
  }
  const own = (range === "none" ? before : ownText(before, range, eol)).replace(LEADING_BLANK_LINES, "");
  if (own.trim() === "") return { before, after: `${block}${eol}`, range };
  return { before, after: `${block}${eol}${eol}${own}${own.endsWith(eol) ? "" : eol}`, range };
}

export function agentsStep(root: string): Step {
  const next = nextAgents(root);
  if ("problem" in next) return { target: AGENTS, status: "kept", detail: next.problem, todo: true };
  const apply = writer(path.join(root, AGENTS), next.after);
  if (next.before === "") return { target: AGENTS, status: "created", detail: "harness rules", apply };
  if (next.range === "none") return { target: AGENTS, status: "updated", detail: "harness rules added at the top, your text kept", apply };
  if (next.after === next.before) return { target: AGENTS, status: "unchanged", detail: "harness rules" };
  if (typeof next.range !== "string" && !blockOnTop(next.before, next.range))
    return { target: AGENTS, status: "updated", detail: "harness rules moved to the top, your text kept", apply };
  return { target: AGENTS, status: "updated", detail: "harness rules replaced, your text kept", apply };
}

/** Whether init replaces or moves a harness block AGENTS.md already holds, as a newer harness's rules do. */
export function blockChanged(root: string): boolean {
  const next = nextAgents(root);
  return !("problem" in next) && next.range !== "none" && next.after !== next.before;
}

function realPath(file: string): string | undefined {
  try {
    return fs.realpathSync(file);
  } catch {
    // a file that does not exist has no real path
    return undefined;
  }
}

/** Claude Code reads CLAUDE.md, not AGENTS.md: the import line brings the harness rules in. */
export function claudeStep(root: string): Step {
  const file = path.join(root, CLAUDE);
  const read = readFile(file);
  if (read === undefined) return { target: CLAUDE, status: "created", detail: `imports ${AGENTS}`, apply: writer(file, `${IMPORT}\n`) };
  if (typeof read === "object") return { target: CLAUDE, status: "kept", detail: read.problem, todo: true };
  // Claude Code takes an @ import anywhere in the text, with or without ./; a link to AGENTS.md is the file itself.
  if (IMPORT_TOKEN.test(read)) return { target: CLAUDE, status: "unchanged", detail: `imports ${AGENTS}` };
  if (fs.realpathSync(file) === realPath(path.join(root, AGENTS))) return { target: CLAUDE, status: "unchanged", detail: `links to ${AGENTS}` };
  return { target: CLAUDE, status: "kept", detail: `add the line ${IMPORT} so Claude Code reads the harness rules`, todo: true };
}

export function agentsSizeNote(root: string): string[] {
  const next = nextAgents(root);
  const bytes = "problem" in next ? (next.bytes ?? 0) : Buffer.byteLength(next.after);
  if (bytes <= CODEX_LIMIT) return [];
  return [
    `${AGENTS} is ${String(bytes)} bytes; Codex stops reading project instructions at 32 KiB (project_doc_max_bytes). Shorten the part outside the harness block.`,
  ];
}
