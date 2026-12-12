import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "./cli-main.ts";
import { unlocked } from "./core/lock.ts";
import { sessionFile, stateDir } from "./core/state/state-file.ts";
import { makeRepo } from "./testing/temp-repo.ts";

const config = (field: string): string =>
  `export default { workspaces: [{ path: ".", shape: "next-modules", tools: "eslint-prettier", next: true }], ${field} };\n`;
const INSTALL_HINT = "Harness dependencies are missing: run `pnpm install --frozen-lockfile` and `pnpm run prepare` before other tool calls.\n";

async function cli(cwd: string, args: string[], input: unknown = {}) {
  let stdout = "";
  let stderr = "";
  const status = await runCli(args, cwd, {
    readInput: () => JSON.stringify(input),
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  });
  return { status, stdout, stderr };
}

const hook = (cwd: string, input: object) => cli(cwd, ["hook", "claude"], { session_id: "s", cwd, ...input });
const preTool = (cwd: string, tool_name: string, tool_input?: unknown) => hook(cwd, { hook_event_name: "PreToolUse", tool_name, tool_input });

describe("the hook command", () => {
  it("denies a misplaced write and records the block, which `blocks` lists and `blocks --false` marks", async () => {
    const repo = makeRepo();
    const denied = await preTool(repo.root, "Write", { file_path: "src/utils/x.ts" });
    expect([denied.status, denied.stderr]).toEqual([2, expect.stringContaining("src-shape")]);
    expect((await cli(repo.root, ["blocks"])).stdout).toContain("structure-write");
    const [record] = fs.readFileSync(path.join(stateDir(repo.root), "blocks.jsonl"), "utf8").split("\n");
    const { id } = JSON.parse(record ?? "") as { id: string };
    expect(await cli(repo.root, ["blocks", "--false", id, "a", "test"])).toEqual({ status: 0, stdout: `Marked ${id} as a false block.\n`, stderr: "" });
    expect(await cli(repo.root, ["blocks", "--false"])).toEqual({ status: 1, stdout: "", stderr: "Usage: blocks --false <id> [note…]\n" });
    const unknown = await cli(repo.root, ["blocks", "--false", "b-none"]);
    expect([unknown.status, unknown.stderr]).toEqual([1, "No block b-none; run `pnpm harness:blocks` to list them.\n"]);
  });

  it("judges a write into another worktree of the repository by that worktree, and leaves another repository and a loose folder alone", async () => {
    const repo = makeRepo({ "tsconfig.json": "{}\n" });
    const linked = path.join(path.dirname(repo.root), "linked");
    repo.git("worktree", "add", "-q", "--detach", linked);
    expect((await preTool(repo.root, "Write", { file_path: path.join(linked, "src/utils/x.ts") })).stderr).toContain("src-shape");
    const locked = await preTool(repo.root, "NotebookEdit", { notebook_path: path.join(linked, "tsconfig.json") });
    expect([locked.status, locked.stderr]).toEqual([2, expect.stringContaining("locked")]);
    expect((await preTool(repo.root, "Write", { file_path: path.join(linked, "src/modules/ads/index.ts") })).status).toBe(0);
    expect((await preTool(repo.root, "Write", { file_path: path.join(makeRepo().root, "src/utils/x.ts") })).status).toBe(0);
    expect((await preTool(repo.root, "Write", { file_path: path.join(path.dirname(path.dirname(repo.root)), "src/utils/x.ts") })).status).toBe(0);
  });

  it.each([
    ["PreToolUse", 2],
    ["PostToolUse", 0],
  ])("fails a malformed %s event with exit %s", async (hook_event_name, status) => {
    const result = await cli(makeRepo().root, ["hook", "claude"], { hook_event_name });
    expect([result.status, result.stdout, result.stderr]).toEqual([status, "", expect.stringContaining("hook event:")]);
  });

  it.each([
    ["PreToolUse", 2],
    ["Stop", 0],
  ])("fails %s outside a git repository with exit %s", async (hook_event_name, status) => {
    const result = await hook(path.dirname(makeRepo().root), { hook_event_name });
    expect([result.status, result.stderr]).toEqual([status, expect.stringContaining("not a git repository")]);
  });

  it("judges the repository that holds the .git folder a hook runs in", async () => {
    const repo = makeRepo();
    expect((await hook(path.join(repo.root, ".git/hooks"), { hook_event_name: "UserPromptSubmit" })).status).toBe(0);
    expect(fs.existsSync(path.join(stateDir(repo.root), sessionFile("task", "s")))).toBe(true);
  });
});

describe("a hook whose harness.config.ts cannot load", () => {
  const configImporting = (target: string) => makeRepo({ "harness.config.ts": `import "${target}";\n\nexport default {};\n` }).root;

  it("lets only the install through while a package is missing, and tells the agent to run it", async () => {
    const root = configImporting("acme-missing-package");
    expect(await preTool(root, "Bash", { command: "pnpm install --frozen-lockfile" })).toEqual({ status: 0, stdout: "", stderr: "" });
    expect(await preTool(root, "Bash", { command: "ls" })).toEqual({ status: 2, stdout: "", stderr: INSTALL_HINT });
    expect((await preTool(root, "Write", { file_path: "src/modules/a/index.ts" })).status).toBe(2);
    expect(await hook(root, { hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "ls" } })).toEqual({
      status: 0,
      stdout: "",
      stderr: INSTALL_HINT,
    });
  });

  it.each([
    ["no tool input", undefined],
    ["a null tool input", null],
    ["no command", { description: "install" }],
    ["a command that is no string", { command: 7 }],
  ])("denies a Bash call with %s while a package is missing", async (_, toolInput) => {
    expect((await preTool(configImporting("acme-missing-package"), "Bash", toolInput)).status).toBe(2);
  });

  it("names a missing harness file, which an install does not bring back", async () => {
    const result = await preTool(configImporting(path.join(import.meta.dirname, "core/gone.ts")), "Bash", { command: "ls" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("its file tooling/harness/core/gone.ts is missing");
  });

  it.each([
    ["a package inside the harness's node_modules", path.join(import.meta.dirname, "node_modules/acme-gone/index.js")],
    ["a file outside the harness", path.join(import.meta.dirname, "../acme-gone.ts")],
  ])("asks for the install when the missing file is %s", async (_, target) => {
    expect((await preTool(configImporting(target), "Bash", { command: "ls" })).stderr).toBe(INSTALL_HINT);
  });

  it("denies a tool call when the config throws, and passes the error on", async () => {
    const root = makeRepo({ "harness.config.ts": 'throw "the config is broken";\n' }).root;
    expect(await preTool(root, "Bash", { command: "pnpm install" })).toEqual({ status: 2, stdout: "", stderr: "harness.config.ts: the config is broken\n" });
    expect((await cli(root, ["check", "fast"])).status).toBe(1);
  });
});

describe("the commands outside hooks", () => {
  it("runs fast and done on the given files, and says when none were given", async () => {
    const repo = makeRepo();
    for (const level of ["fast", "done"]) {
      const said = `No files were given, so check ${level} judged nothing; \`check ci\` judges the whole tree.\n`;
      expect(await cli(repo.root, ["check", level])).toEqual({ status: 0, stdout: said, stderr: "" });
      expect((await cli(repo.root, ["check", level, "package.json"])).stdout).not.toContain("No files were given");
    }
  });

  it("fails the audit on a finding, and reports one in a legacy file as pre-existing", async () => {
    const repo = makeRepo({ "src/utils/x.ts": "\n" });
    const blocking = await cli(repo.root, ["audit"]);
    expect([blocking.status, blocking.stdout]).toEqual([1, expect.stringContaining("src-shape")]);
    repo.write("harness.config.ts", config('legacy: "harness-legacy.json"'));
    repo.write("harness-legacy.json", JSON.stringify({ version: 1, files: ["src/utils/x.ts"] }));
    const legacy = await cli(repo.root, ["audit"]);
    expect(legacy.stdout).toContain("Pre-existing in legacy files (not blocking):\nsrc/utils/x.ts");
    expect(legacy.stdout.split("Pre-existing")[0]).not.toContain("src/utils/x.ts");
  });

  it("passes legacy init and prune to their own step, which says what is missing", async () => {
    const prune = await cli(makeRepo({ "harness.config.ts": config('legacy: "harness-legacy.json"') }).root, ["legacy", "prune"]);
    expect([prune.status, prune.stderr]).toEqual([1, "harness-legacy.json does not exist; write it with `legacy init` first.\n"]);
    const init = await cli(makeRepo().root, ["legacy", "init"]);
    expect([init.status, init.stderr]).toEqual([1, 'harness.config.ts sets no legacy path; add `legacy: "<path>.json"` first.\n']);
  });

  it("writes the upstream list of the tracked files", async () => {
    const repo = makeRepo({ "harness.config.ts": config('upstream: "kit-files.json"'), "src/app/page.tsx": "\n" });
    const synced = await cli(repo.root, ["upstream", "sync"]);
    expect(synced.stdout).toBe("Wrote kit-files.json with 2 files (every tracked file). Every other file is the project's own. Commit it.\n");
    expect(JSON.parse(repo.read("kit-files.json"))).toEqual({ version: 1, files: ["harness.config.ts", "src/app/page.tsx"] });
  });

  it("unlocks and locks the harness of the repository", async () => {
    const repo = makeRepo();
    const opened = await cli(repo.root, ["unlock"]);
    expect([opened.stdout, unlocked(repo.root)]).toEqual([expect.stringMatching(/^Harness unlocked for \d+ hours in /), true]);
    expect(await cli(repo.root, ["lock"])).toEqual({ status: 0, stdout: `Harness locked in ${fs.realpathSync(repo.root)}.\n`, stderr: "" });
    expect(unlocked(repo.root)).toBe(false);
  });

  it("wires the harness into a repository with init, and fails on a conflict until --force settles it", async () => {
    const repo = makeRepo({ "package.json": '{\n  "name": "notes"\n}\n' });
    const conflict = await cli(repo.root, ["init"]);
    expect([conflict.status, conflict.stdout]).toEqual([1, expect.stringMatching(/^conflict git config core\.hooksPath: .*; --force sets it to \.githooks$/m)]);
    expect((await cli(repo.root, ["init", "--force"])).status).toBe(0);
    expect(repo.git("config", "core.hooksPath").trim()).toBe(".githooks");
  });

  it.each([[[]], [["init", "--everything"]], [["legacy", "init", "extra"]], [["upstream", "sync", "main", "extra"]], [["lock", "now"]]])(
    "prints the usage for %j",
    async (args) => {
      const result = await cli(makeRepo().root, args);
      expect([result.status, result.stderr]).toEqual([1, expect.stringMatching(/^Usage: hook <claude\|codex> \| check/)]);
    },
  );
});
