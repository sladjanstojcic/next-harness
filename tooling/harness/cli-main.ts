import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const INSTALL_COMMAND =
  /^[ \t]*(?:cd[ \t]+[\w@./:=^~-]+[ \t]*&&[ \t]*)?(?:corepack[ \t]+)?(?:pnpm|npm)[ \t]+(?:install|i|ci)(?:[ \t]+--(?:frozen-lockfile|prefer-offline|offline|no-audit|no-fund|silent|ignore-scripts|loglevel=[a-z-]+|reporter=[a-z-]+))*[ \t]*$/;
const INSTALL_HINT = "Harness dependencies are missing: run `pnpm install --frozen-lockfile` and `pnpm run prepare` before other tool calls.";
const USAGE =
  "Usage: hook <claude|codex> | check <fast|done|ci> [paths…] | audit | blocks [--false <id> [note…]] | legacy <init|prune> | upstream sync [<git ref>] | init [--force] [--codex-user] [--parent-folder] [--starter] | lock | unlock";

/** Where the CLI reads a hook event and writes its output; the process's own streams outside tests. */
interface CliIo {
  readInput(): string;
  stdout(text: string): void;
  stderr(text: string): void;
}

/** The failed import behind an error; loading harness.config.ts wraps it, as in a new worktree whose packages are not installed yet. */
function missingDependency(error: unknown): Error | undefined {
  if (!(error instanceof Error)) return undefined;
  return "code" in error && error.code === "ERR_MODULE_NOT_FOUND" ? error : missingDependency(error.cause);
}

/** The harness's own file a failed import names, relative to the harness; undefined when a package is missing. */
function missingHarnessFile(error: Error): string | undefined {
  const target = /^Cannot find module '([^']+)'/.exec(error.message)?.[1];
  if (target === undefined || !path.isAbsolute(target)) return undefined;
  const relative = path.relative(import.meta.dirname, target);
  return relative.startsWith("..") || relative.split(path.sep).includes("node_modules") ? undefined : relative.split(path.sep).join("/");
}

function missingHint(error: Error): string {
  const file = missingHarnessFile(error);
  if (file === undefined) return INSTALL_HINT;
  return `The harness cannot load: its file tooling/harness/${file} is missing, and an install does not bring it back. Restore or create that file (for example \`git checkout -- tooling/harness/${file}\`); every tool call is denied until then, so ask the user to do it in their own terminal.`;
}

function isInstallCommand(input: unknown): boolean {
  if (typeof input !== "object" || input === null || !("tool_name" in input) || input.tool_name !== "Bash" || !("tool_input" in input)) return false;
  const toolInput = input.tool_input;
  return (
    typeof toolInput === "object" &&
    toolInput !== null &&
    "command" in toolInput &&
    typeof toolInput.command === "string" &&
    INSTALL_COMMAND.test(toolInput.command)
  );
}

function gitRoot(cwd: string): string {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function resolveRoot(cwd: string): string {
  try {
    return gitRoot(cwd);
  } catch (error) {
    const segments = cwd.split(path.sep);
    const gitSegment = segments.lastIndexOf(".git");
    if (gitSegment <= 0) throw error;
    return gitRoot(segments.slice(0, gitSegment).join(path.sep) || path.sep);
  }
}

/** The file an Edit, Write or NotebookEdit call names. */
function writtenFile(input: unknown): string | undefined {
  const toolInput = typeof input === "object" && input !== null && "tool_input" in input ? input.tool_input : undefined;
  if (typeof toolInput !== "object" || toolInput === null) return undefined;
  let file: unknown;
  if ("file_path" in toolInput) file = toolInput.file_path;
  else if ("notebook_path" in toolInput) file = toolInput.notebook_path;
  return typeof file === "string" && file !== "" ? file : undefined;
}

/** The gate a `check` mode runs. */
async function runGate(mode: "fast" | "done" | "ci", root: string, paths: string[], io: CliIo) {
  if (mode === "ci") return (await import("./core/gates/ci-gate.ts")).ciGate(root, (line) => io.stderr(`${line}\n`));
  if (mode === "fast") return (await import("./core/gates/fast-gate.ts")).fastGate(root, paths);
  return (await import("./core/gates/done-gate.ts")).doneGate(root, paths);
}

const commonDir = (root: string): string =>
  execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/**
 * The checkout a hook judges: the session's, or another worktree of the same repository when the tool writes a file
 * there, so a session started in one worktree cannot edit a locked or misplaced file in the next. A file in any other
 * repository is not this harness's to judge.
 */
function hookRoot(cwd: string, input: unknown): string {
  const own = resolveRoot(cwd);
  const file = writtenFile(input);
  if (file === undefined) return own;
  try {
    let folder = path.dirname(path.resolve(cwd, file));
    while (!fs.existsSync(folder) && folder !== path.dirname(folder)) folder = path.dirname(folder);
    const holder = gitRoot(folder);
    return holder !== own && commonDir(holder) === commonDir(own) ? holder : own;
  } catch {
    // a path git cannot place belongs to this checkout
    return own;
  }
}

async function hookCommand(mode: "claude" | "codex", input: unknown, root: string, io: CliIo): Promise<number> {
  const { parseEvent } = await import("./core/hooks/event.ts");
  const { handleEvent } = await import("./core/hooks/handle.ts");
  const { renderResponse } = await import("./core/hooks/respond.ts");
  const { recordBlock } = await import("./core/telemetry.ts");
  const event = parseEvent(mode, input, root);
  const outcome = await handleEvent(event, root);
  recordBlock(root, event, outcome);
  const response = renderResponse(mode, event.event, outcome);
  io.stdout(response.stdout);
  io.stderr(response.stderr);
  return response.exitCode;
}

/** A hook of a session started in the folder above the repository: the checkout each event is about judges it. */
async function relayCommand(mode: string | undefined, input: unknown, io: CliIo): Promise<number> {
  if (mode !== "claude" && mode !== "codex") throw new Error(USAGE);
  const { relayEvent } = await import("./core/parent-folder/relay.ts");
  const answer = await relayEvent(mode, input);
  io.stdout(answer.stdout);
  io.stderr(answer.stderr);
  return answer.code;
}

async function checkCommand(mode: "fast" | "done" | "ci", paths: string[], root: string, io: CliIo): Promise<number> {
  const result = await runGate(mode, root, paths, io);
  if (result.report) io.stdout(`${result.report}\n`);
  if (mode !== "ci" && paths.length === 0) io.stdout(`No files were given, so check ${mode} judged nothing; \`check ci\` judges the whole tree.\n`);
  return result.passed ? 0 : 1;
}

async function auditCommand(root: string, io: CliIo): Promise<number> {
  const { audit } = await import("./core/audit/audit.ts");
  const { formatFindings } = await import("./core/audit/finding.ts");
  const { PRE_EXISTING_HEADING, splitLegacy } = await import("./core/classes.ts");
  const { blocking, preExisting } = splitLegacy(root, audit(root));
  if (blocking.length > 0) io.stdout(`${formatFindings(blocking)}\n`);
  if (preExisting.length > 0) io.stdout(`${PRE_EXISTING_HEADING}\n${formatFindings(preExisting)}\n`);
  return blocking.length === 0 ? 0 : 1;
}

async function blocksCommand(mode: string | undefined, [id, ...note]: string[], root: string, io: CliIo): Promise<number> {
  const { markFalseBlock, summarizeBlocks } = await import("./core/telemetry.ts");
  if (mode === undefined) {
    io.stdout(`${summarizeBlocks(root)}\n`);
    return 0;
  }
  if (id === undefined) throw new Error("Usage: blocks --false <id> [note…]");
  if (!markFalseBlock(root, id, note.join(" "))) throw new Error(`No block ${id}; run \`pnpm harness:blocks\` to list them.`);
  io.stdout(`Marked ${id} as a false block.\n`);
  return 0;
}

async function initCommand(flags: string[], root: string, io: CliIo): Promise<number> {
  // The rest of init needs the harness's own dependencies, which a fresh subtree does not have yet.
  const { bootstrapHarness } = await import("./core/init/bootstrap.ts");
  const bootstrap = bootstrapHarness(root, flags);
  if (!bootstrap.ready) {
    io.stdout(`${bootstrap.report}\n`);
    return 0;
  }
  const { initHarness } = await import("./core/init/init.ts");
  const result = initHarness(root, { force: flags.includes("--force"), starter: flags.includes("--starter") });
  io.stdout(`${result.report}\n`);
  if (result.ok && flags.includes("--codex-user")) {
    const { installCodexHooks } = await import("./core/init/codex-user.ts");
    const user = installCodexHooks(root, os.homedir());
    io.stdout(
      `Codex user hooks: ${String(user.added)} added in ${user.file}. They run only inside linked git worktrees; review them once in Codex with /hooks.\n`,
    );
  }
  if (result.ok && flags.includes("--parent-folder")) {
    const { installParentHooks } = await import("./core/parent-folder/install.ts");
    const { written, kept } = installParentHooks(root);
    // A hook of the user's own that passes the same events on would judge each one a second time.
    const others =
      kept === 0
        ? ""
        : ` ${String(kept)} other hook ${kept === 1 ? "entry stays" : "entries stay"} there: remove one that calls a harness, or every check runs twice.`;
    io.stdout(
      `Parent folder hooks: written in ${written.join(" and ")}. A session started in ${path.dirname(root)} is judged in each repository there that holds the harness.${others}\n`,
    );
  }
  for (const line of result.closing) io.stdout(`${line}\n`);
  return result.ok ? 0 : 1;
}

async function lockCommand(command: "lock" | "unlock", root: string, io: CliIo): Promise<number> {
  const { lock, unlock, UNLOCK_HOURS } = await import("./core/lock.ts");
  if (command === "unlock") {
    unlock(root);
    io.stdout(`Harness unlocked for ${String(UNLOCK_HOURS)} hours in ${root}. Run \`pnpm harness:lock\` when the change is done.\n`);
  } else {
    lock(root);
    io.stdout(`Harness locked in ${root}.\n`);
  }
  return 0;
}

const INIT_FLAGS = new Set(["--force", "--codex-user", "--parent-folder", "--starter"]);

/** The commands that set the harness up or change its state, rather than judge the code. */
async function setupCommand([command, mode, ...paths]: string[], root: string, io: CliIo): Promise<number> {
  if (command === "legacy" && (mode === "init" || mode === "prune") && paths.length === 0) {
    const { initLegacy, pruneLegacy } = await import("./core/legacy.ts");
    const { resolveHarness } = await import("./core/path-check.ts");
    io.stdout(`${await (mode === "init" ? initLegacy : pruneLegacy)(root, resolveHarness(root))}\n`);
    return 0;
  }
  if (command === "upstream" && mode === "sync" && paths.length <= 1) {
    const { syncUpstream } = await import("./core/upstream.ts");
    const { loadConfig } = await import("./config.ts");
    io.stdout(`${syncUpstream(root, loadConfig(root), paths[0])}\n`);
    return 0;
  }
  const flags = [mode, ...paths].filter((flag) => flag !== undefined);
  if (command === "init" && flags.every((flag) => INIT_FLAGS.has(flag))) return initCommand(flags, root, io);
  if ((command === "lock" || command === "unlock") && mode === undefined) return lockCommand(command, root, io);
  throw new Error(USAGE);
}

async function dispatch(args: string[], root: string, input: unknown, io: CliIo): Promise<number> {
  const [command, mode, ...paths] = args;
  if (command === "hook" && (mode === "claude" || mode === "codex")) return hookCommand(mode, input, root, io);
  if (command === "check" && (mode === "fast" || mode === "done" || mode === "ci")) return checkCommand(mode, paths, root, io);
  if (command === "audit" && mode === undefined) return auditCommand(root, io);
  if (command === "blocks" && (mode === undefined || mode === "--false")) return blocksCommand(mode, paths, root, io);
  return setupCommand(args, root, io);
}

/** Runs one harness command and returns its exit code; a hook fails closed only before a tool runs. */
export async function runCli(args: string[], cwd: string, io: CliIo): Promise<number> {
  const command = args[0];
  let preTool = false;
  let input: unknown;
  try {
    // Parse the event header before resolving the checkout so pre-tool errors fail closed.
    if (command === "hook") {
      input = JSON.parse(io.readInput());
      preTool = typeof input === "object" && input !== null && "hook_event_name" in input && input.hook_event_name === "PreToolUse";
      // The session's folder is no checkout there, so the relay runs before one is resolved.
      if (args[2] === "--parent-folder") return await relayCommand(args[1], input, io);
    }
    const root = command === "hook" ? hookRoot(cwd, input) : resolveRoot(cwd);
    if (command === "hook" || command === "check" || command === "audit") (await import("./config.ts")).loadConfig(root);
    return await dispatch(args, root, input, io);
  } catch (error) {
    const missing = command === "hook" ? missingDependency(error) : undefined;
    if (missing !== undefined) {
      // A fresh clone has no node_modules yet: let the install through and tell the agent what to run first.
      const allowed = !preTool || isInstallCommand(input);
      if (!allowed || !preTool) io.stderr(`${missingHint(missing)}\n`);
      return allowed ? 0 : 2;
    }
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    if (command !== "hook") return 1;
    return preTool ? 2 : 0;
  }
}
