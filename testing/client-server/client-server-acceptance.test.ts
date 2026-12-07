import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "../../core/audit/audit.ts";
import * as runner from "../../core/gates/run-tool.ts";
import { parseEvent } from "../../core/hooks/event.ts";
import { handleEvent } from "../../core/hooks/handle.ts";
import { CLIENT_SERVER_LAYOUT } from "../../shapes/client-server/source-rules.ts";
import type { RepoFixture } from "../temp-repo.ts";
import { clientServerProject } from "./client-server-repo.ts";

afterEach(() => vi.restoreAllMocks());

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
  it("passes the audit as written", () => {
    expect(audit(fs.realpathSync(clientServerProject().root))).toEqual([]);
  });

  it.each([
    ["src/client/a.test.ts", "test-place"],
    ["src/lib/a.ts", "src-shape"],
    ["bin/a.mjs", "js-file"],
  ])("denies a write to %s as %s", async (file, rule) => {
    const outcome = await session(clientServerProject()).before(file);
    expect(outcome).toMatchObject({ kind: "deny", guard: "structure-write" });
    expect(outcome.reason).toContain(rule);
    expect(outcome.reason?.endsWith(CLIENT_SERVER_LAYOUT), outcome.reason).toBe(true);
  });

  it("blocks an entry that starts both sides", async () => {
    recordSteps();
    const both = 'import { runCli } from "../src/client/cli.ts";\nimport { status } from "../src/server/admin.ts";\n\nconsole.log(status("/tmp/a"), runCli);\n';
    const outcome = await session(clientServerProject()).write("bin/notes-all.ts", both);
    expect(outcome.kind).toBe("block");
    expect(outcome.findings?.map(({ rule }) => rule)).toEqual(["entry-side"]);
  });

  it("blocks a package the service would load at run time", async () => {
    recordSteps();
    const outcome = await session(clientServerProject()).write("src/server/check.ts", 'import { z } from "zod";\n\nexport const text = z.string();\n');
    expect(outcome.kind).toBe("block");
    expect(outcome.findings?.map(({ rule }) => rule)).toEqual(["runtime-package"]);
  });

  it("gives the session src/shared/ and the entries in bin/ at its start", async () => {
    const context = (await session(clientServerProject()).start()).context ?? "";
    expect(context).toContain("## src/shared\n\n- `note.ts`: `Note`, `isNote`\n- `protocol.ts`:");
    expect(context).toContain("## bin\n\n- `notes-server.ts`:");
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
    expect(await hooks.write("src/server/admin.ts", admin)).toEqual({ kind: "allow" });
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
