import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG_FILE } from "../../config.ts";
import { patchPaths } from "../hooks/patch-paths.ts";
import { isInside, realPath } from "../hooks/shell.ts";

/** The last word of a hook command the parent folder's settings hold: the event comes from a session started there. */
export const PARENT_FLAG = "--parent-folder";

/** The folder above this harness's repository. */
const PARENT = path.resolve(import.meta.dirname, "../../../../..");

/** The part of a hook event the relay reads; each checkout's harness reads the rest. */
const relayed = z.looseObject({
  hook_event_name: z.string().optional(),
  cwd: z.string().optional(),
  tool_name: z.string().optional(),
  tool_input: z.looseObject({ file_path: z.string().optional(), notebook_path: z.string().optional(), command: z.string().optional() }).optional(),
});
const startContext = z.object({ hookSpecificOutput: z.object({ additionalContext: z.string() }) });

const holdsHarness = (dir: string): boolean => fs.existsSync(path.join(dir, "tooling/harness/cli.ts")) && fs.existsSync(path.join(dir, CONFIG_FILE));

/** The working copies git knows for a checkout that hold the harness, the repository's own folder first. */
function workingCopies(checkout: string): string[] {
  try {
    const list = execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: checkout, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return [...list.matchAll(/^worktree (.+)$/gm)].map((match) => match[1] ?? "").filter(holdsHarness);
  } catch {
    // a folder that holds the harness's files outside a git repository has no checkout to judge
    return [];
  }
}

/** Each repository in the folder that holds the harness, as its working copies wherever they are. */
export function repositories(parent: string): string[][] {
  const byFirst = new Map<string, string[]>();
  for (const entry of fs.readdirSync(parent, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const folder = path.join(parent, entry.name);
    if (!entry.isDirectory() || !holdsHarness(folder)) continue;
    const copies = workingCopies(folder);
    if (copies[0] !== undefined && !byFirst.has(copies[0])) byFirst.set(copies[0], copies);
  }
  return [...byFirst.values()];
}

/** Whether a shell command names the folder, with a path boundary on both sides. */
function names(command: string, folder: string): boolean {
  return new RegExp(`(^|[\\s"'=(:/])${folder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[\\s"'/;&|)])`).test(command);
}

/**
 * The checkouts an event of a session started in `parent` is about. A write is about the checkout that holds the file,
 * a prompt and the end of a turn about every checkout, since the turn may write to any of them, and a shell command
 * about the checkout it runs in and those whose folder it names.
 */
export function targets(input: unknown, parent: string): string[] {
  const event = relayed.parse(input);
  const cwd = realPath(event.cwd ?? parent);
  const groups = repositories(parent);
  const all = groups.flat();
  // The deepest checkout wins, for a working copy that sits inside its repository's folder.
  const holder = (target: string): string | undefined => all.filter((checkout) => isInside(checkout, target)).sort((a, b) => b.length - a.length)[0];
  const holding = (files: string[]): string[] => [...new Set(files.flatMap((file) => holder(realPath(path.resolve(cwd, file))) ?? []))];
  if (event.hook_event_name === "SessionStart") return groups.flatMap((copies) => copies.slice(0, 1));
  if (event.hook_event_name === "UserPromptSubmit" || event.hook_event_name === "Stop") return all;
  const { file_path: filePath, notebook_path: notebookPath, command } = event.tool_input ?? {};
  const file = filePath ?? notebookPath;
  if (file !== undefined) return holding([file]);
  if (command === undefined) return [];
  if (event.tool_name === "apply_patch") return holding(patchPaths(command).map((patched) => patched.path));
  const forms = (checkout: string): string[] =>
    [path.relative(parent, checkout), path.relative(cwd, checkout)].filter((form) => form !== "" && !form.startsWith(".."));
  const named = all.filter((checkout) => forms(checkout).some((form) => names(command, form)));
  const here = holder(cwd);
  return [...new Set([...(here === undefined ? [] : [here]), ...named])];
}

interface Answer {
  code: number;
  stdout: string;
  stderr: string;
}

/** Each repository's map of its code under its folder's name; one repository's answer goes through as it is. */
function joinedContext(parent: string, answers: readonly (readonly [string, Answer])[]): string {
  const said = answers.filter(([, { stdout }]) => stdout !== "");
  if (said.length < 2) return said[0]?.[1].stdout ?? "";
  const parts = said.map(
    ([root, { stdout }]) => `# ${path.relative(parent, root)}\n\n${startContext.parse(JSON.parse(stdout)).hookSpecificOutput.additionalContext}`,
  );
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: parts.join("\n\n") } });
}

/** One checkout's own harness on one event, run in that checkout. */
function ask(root: string, client: "claude" | "codex", text: string): Promise<Answer> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, "tooling/harness/cli.ts"), "hook", client], {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    const answer = { code: 1, stdout: "", stderr: "" };
    child.stdout.on("data", (chunk) => (answer.stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (answer.stderr += String(chunk)));
    child.on("error", (error) => resolve({ ...answer, stderr: `${answer.stderr}${error.message}\n` }));
    child.on("close", (code) => resolve({ ...answer, code: code ?? 1 }));
    child.stdin.end(text);
  });
}

/** A variable, a pattern or a substitution: the command's text does not say every folder it reaches. */
const HIDES_FOLDER = /[$*?`[]/;

/**
 * Passes one event on to the harness of each checkout it is about, and answers as the first one that objects. A shell
 * command can change a checkout it neither runs in nor names, so each of the other checkouts hears it too: it records
 * its tree before the command and judges what changed after it. Its guards read the command only when the text hides
 * where it goes; a plain command about a neighbour without the harness is not theirs to deny, and reads as one that
 * does nothing.
 * shortcut: a script the command starts can still reach a checkout unread; what it changed there is judged after it.
 */
export async function relayEvent(client: "claude" | "codex", input: unknown, parent = realPath(PARENT)): Promise<Answer> {
  // A session started inside a checkout has that checkout's own hook settings.
  const started = process.env.CLAUDE_PROJECT_DIR;
  if (started !== undefined && holdsHarness(started)) return { code: 0, stdout: "", stderr: "" };
  const event = relayed.parse(input);
  const about = targets(input, parent);
  const shell = event.tool_input?.command !== undefined && event.tool_name !== "apply_patch";
  const others = shell
    ? repositories(parent)
        .flat()
        .filter((root) => !about.includes(root))
    : [];
  const read = JSON.stringify(input);
  const unread = HIDES_FOLDER.test(event.tool_input?.command ?? "") ? read : JSON.stringify({ ...event, tool_input: { ...event.tool_input, command: "true" } });
  const roots = [...about, ...others];
  const answers = await Promise.all(roots.map((root) => ask(root, client, about.includes(root) ? read : unread)));
  // Several checkouts deny a command they all read in the same words, so the first one's answer is the whole answer.
  const objecting = answers.find(({ code, stdout }) => code !== 0 || stdout.includes('"decision"') || stdout.includes('"permissionDecision"'));
  if (objecting !== undefined) return objecting;
  const stderr = answers.map((answer) => answer.stderr).join("");
  const paired = roots.map((root, index) => [root, answers[index] ?? { code: 0, stdout: "", stderr: "" }] as const);
  if (event.hook_event_name === "SessionStart") return { code: 0, stdout: joinedContext(parent, paired), stderr };
  return { code: 0, stdout: answers.findLast(({ stdout }) => stdout !== "")?.stdout ?? "", stderr };
}
