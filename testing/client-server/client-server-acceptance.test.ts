import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { audit } from "../../core/audit/audit.ts";
import * as runner from "../../core/gates/run-tool.ts";
import { parseEvent } from "../../core/hooks/event.ts";
import { handleEvent } from "../../core/hooks/handle.ts";
import { CLIENT_SERVER_LAYOUT } from "../../shapes/client-server/source-rules.ts";
import type { RepoFixture } from "../temp-repo.ts";
import { clientServerFiles, clientServerProject } from "./client-server-repo.ts";

afterEach(() => vi.restoreAllMocks());

const binOf = (manifest: string): Record<string, string> => z.object({ bin: z.record(z.string(), z.string()) }).parse(JSON.parse(manifest)).bin;

/** The hooks as an agent session meets them. */
function session(repo: RepoFixture) {
  const send = (hook: string, extra: Record<string, unknown> = {}) =>
    handleEvent(parseEvent("claude", { session_id: "notes", cwd: repo.root, hook_event_name: hook, ...extra }, repo.root), repo.root);
  const tool = (hook: "PreToolUse" | "PostToolUse", input: Record<string, unknown>) => send(hook, { tool_name: "Write", tool_input: input });
  return {
    start: () => send("SessionStart", { source: "startup" }),
    prompt: () => send("UserPromptSubmit", { prompt: "go" }),
    stop: () => send("Stop", { stop_hook_active: false }),
    before: (file: string) => tool("PreToolUse", { file_path: path.join(repo.root, file), content: "" }),
    async shell(command: string, change: () => void) {
      const bash = (hook: string) => send(hook, { tool_name: "Bash", tool_input: { command } });
      const pre = await bash("PreToolUse");
      if (pre.kind !== "allow") return pre;
      change();
      return bash("PostToolUse");
    },
    async write(file: string, text: string) {
      const input = { file_path: path.join(repo.root, file), content: text };
      const pre = await tool("PreToolUse", input);
      if (pre.kind !== "allow") return pre;
      repo.write(file, text);
      return tool("PostToolUse", input);
    },
  };
}

/**
 * Every tool step the gates start, by name, with each stubbed to find nothing; `runScript` runs the package's test script
 * for real, and never where node_modules links to another folder: pnpm installs before a run and would prune that folder.
 */
function recordSteps(runScript = false): string[] {
  const steps: string[] = [];
  const real = runner.runTool;
  vi.spyOn(runner, "runTool").mockImplementation(async (root, step) => {
    steps.push(step.name);
    if (!runScript || step.name !== "test") return [];
    const modules = path.join(root, "node_modules");
    if (fs.lstatSync(modules, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error(`${modules} is a link; run the script in clientServerProject(false)`);
    return real(root, step);
  });
  return steps;
}

describe("a notes tool in the node-client-server shape", () => {
  it("names each program's entry in package.json bin", () => {
    const files = clientServerFiles();
    const bin = binOf(files["package.json"] ?? "");
    expect(bin).toEqual({ notes: "src/client/notes.ts", "notes-server": "src/server/notes-server.ts", notesd: "src/server/notesd.ts" });
    expect(Object.keys(files)).toEqual(expect.arrayContaining(Object.values(bin)));
  });

  it("runs the status command a linked install puts on the path", () => {
    const tool = clientServerProject(false).root;
    const user = path.join(tool, "../user");
    fs.mkdirSync(user);
    fs.writeFileSync(path.join(user, "package.json"), JSON.stringify({ name: "user", private: true, dependencies: { notes: "link:../repo" } }));
    const install = spawnSync("pnpm", ["install", "--offline"], { cwd: user, encoding: "utf8", timeout: 90_000 });
    expect(install.status, install.stderr + install.stdout).toBe(0);
    const socket = path.join(user, "unused.sock");
    const status = spawnSync(path.join(user, "node_modules/.bin/notes-server"), [], { encoding: "utf8", env: { ...process.env, NOTES_SOCKET: socket } });
    expect({ code: status.status, out: status.stdout, err: status.stderr }).toEqual({ code: 0, out: "notesd is not running\n", err: "" });
  });

  it("passes the audit as written", () => {
    expect(audit(fs.realpathSync(clientServerProject().root))).toEqual([]);
  });

  it.each([
    ["src/client/a.test.ts", "test-place"],
    ["src/lib/a.ts", "src-shape"],
    ["src/server/store/notes.ts", "src-shape"],
    ["bin/notes.ts", "src-shape"],
    ["src/client/modules/notes/handlers.ts", "module-shape"],
    ["src/client/a.mjs", "js-file"],
  ])("denies a write to %s as %s", async (file, rule) => {
    const outcome = await session(clientServerProject()).before(file);
    expect(outcome).toMatchObject({ kind: "deny", guard: "structure-write" });
    expect(outcome.reason).toContain(rule);
    expect(outcome.reason?.endsWith(CLIENT_SERVER_LAYOUT), outcome.reason).toBe(true);
  });

  it("lets an older project move its entries out of bin/ and an area into modules/ with git mv", async () => {
    const current = clientServerFiles();
    const older = Object.fromEntries(Object.entries(current).filter(([file]) => !/^src\/server\/(?:notesd\.ts|modules\/)/.test(file)));
    const manifest = current["package.json"] ?? "";
    const repo = clientServerProject(true, {
      ...older,
      "package.json": manifest.replace('"src/server/notesd.ts"', '"bin/notesd.ts"'),
      "bin/notesd.ts": current["src/server/notesd.ts"] ?? "",
      "src/server/notebook/index.ts": current["src/server/modules/notebook/index.ts"] ?? "",
      "src/server/notebook/handlers.ts": current["src/server/modules/notebook/handlers.ts"] ?? "",
    });
    recordSteps();
    const hooks = session(repo);
    await hooks.prompt();
    const move = (from: string, to: string) =>
      hooks.shell(`mkdir -p ${path.dirname(to)} && git mv ${from} ${to}`, () => {
        fs.mkdirSync(path.join(repo.root, path.dirname(to)), { recursive: true });
        repo.git("mv", from, to);
      });
    expect(await move("bin/notesd.ts", "src/server/notesd.ts")).toEqual({ kind: "allow" });
    expect(await move("src/server/notebook", "src/server/modules/notebook")).toEqual({ kind: "allow" });
    expect(repo.git("status", "--porcelain").split("\n").filter(Boolean).sort()).toEqual([
      "R  bin/notesd.ts -> src/server/notesd.ts",
      "R  src/server/notebook/handlers.ts -> src/server/modules/notebook/handlers.ts",
      "R  src/server/notebook/index.ts -> src/server/modules/notebook/index.ts",
    ]);
    expect(await hooks.write("package.json", manifest)).toMatchObject({ kind: "allow" });
    for (const entry of Object.values(binOf(manifest))) expect(fs.existsSync(path.join(repo.root, entry)), entry).toBe(true);
  });

  it("blocks an entry that starts both sides", async () => {
    recordSteps();
    const both = 'import { runCli } from "./app/cli.ts";\nimport { status } from "../server/app/admin.ts";\n\nconsole.log(status("/tmp/a"), runCli);\n';
    const outcome = await session(clientServerProject()).write("src/client/notes-all.ts", both);
    expect(outcome.kind).toBe("block");
    expect(outcome.findings?.map(({ rule }) => rule)).toEqual(["entry-side"]);
  });

  it("blocks a package the service would load at run time", async () => {
    recordSteps();
    const outcome = await session(clientServerProject()).write("src/server/app/check.ts", 'import { z } from "zod";\n\nexport const text = z.string();\n');
    expect(outcome.kind).toBe("block");
    expect(outcome.findings?.map(({ rule }) => rule)).toEqual(["runtime-package"]);
  });

  it("gives the session src/shared/ and each side's entries at its start", async () => {
    const context = (await session(clientServerProject()).start()).context ?? "";
    expect(context).toContain("## src/shared\n\n- `note.ts`: `Note`, `isNote`\n- `protocol.ts`:");
    expect(context).toContain("## src/client\n\n- `notes.ts`");
    expect(context).toContain("## src/server\n\n- `notes-server.ts`:");
    expect(context).toContain("- `notesd.ts`:");
  });

  it("refuses to run a test step where node_modules is a link", async () => {
    recordSteps(true);
    const harmless = { name: "test", command: ["node", "-e", ""], timeoutMs: 10_000, findings: () => [] };
    await expect(runner.runTool(clientServerProject().root, harmless)).rejects.toThrow("node_modules");
  });

  it("runs tsc, lint, the analysis and the test script at Stop, and blocks a failing script", async () => {
    const repo = clientServerProject(false);
    const steps = recordSteps(true);
    const hooks = session(repo);
    await hooks.prompt();
    const admin = "export function status(socketPath: string): string {\n  return `notesd uses ${socketPath}`;\n}\n";
    expect(await hooks.write("src/server/app/admin.ts", admin)).toEqual({ kind: "allow" });
    steps.length = 0;
    expect(await hooks.stop()).toEqual({ kind: "allow" });
    expect(steps).toEqual(["tsc", "eslint", "depcruise", "knip", "jscpd", "test"]);
    const failing = 'import assert from "node:assert/strict";\nimport { test } from "node:test";\n\ntest("fails", () => {\n  assert.equal(1, 2);\n});\n';
    expect(await hooks.write("test/failing.test.ts", failing)).toEqual({ kind: "allow" });
    const stopped = await hooks.stop();
    expect(stopped.kind).toBe("block");
    expect(stopped.findings?.map(({ rule }) => rule)).toEqual(["test-failed"]);
  });
});
