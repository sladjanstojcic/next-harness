import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as fast from "../gates/fast-gate.ts";
import * as runner from "../gates/run-tool.ts";
import { taskState } from "../gates/repair-budget.ts";
import { readState, sessionFile, stateDir } from "../state/state-file.ts";
import { readTouched } from "../state/touched.ts";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { parseEvent, type Client } from "./event.ts";
import { handleEvent } from "./handle.ts";
import { renderResponse } from "./respond.ts";

afterEach(() => vi.restoreAllMocks());
const sessionOf = (client: Client): string => (client === "codex" ? "thr_123" : "abc123");
const taskFile = (client: Client): string => sessionFile("task", sessionOf(client));
function event(root: string, name: string, client: Client = "claude", extra: Record<string, unknown> = {}) {
  const raw: unknown = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", client, `${name}.json`), "utf8"));
  return parseEvent(client, { ...z.record(z.string(), z.unknown()).parse(raw), cwd: root, ...extra }, root);
}
async function writeThroughHook(repo: RepoFixture, file: string, text: string): Promise<void> {
  repo.write(file, text);
  await handleEvent(event(repo.root, "post-tool", "claude", { tool_input: { file_path: file } }), repo.root);
}

describe("handleEvent", () => {
  it.each<Client>(["claude", "codex"])("starts a task on a %s user prompt", async (client) => {
    const repo = makeRepo();
    expect(await handleEvent(event(repo.root, "user-prompt-submit", client), repo.root)).toEqual({ kind: "allow" });
    const saved = readState(repo.root, taskFile(client), taskState)!;
    expect(saved).toMatchObject({ attempts: 0, lastReport: null });
    expect(saved.tree).toMatch(/^[a-f0-9]+$/);
  });

  it("denies a Write into src/utils with placement guidance", async () => {
    const repo = makeRepo();
    const outcome = await handleEvent(
      event(repo.root, "pre-tool-edit", "claude", {
        tool_name: "Write",
        tool_input: { file_path: "src/utils/x.ts" },
      }),
      repo.root,
    );
    expect(outcome.kind).toBe("deny");
    expect(outcome.reason).toContain("src-shape");
    expect(outcome.reason).toContain("src/shared/lib/");
  });

  it("formats and audits the files a shell command changed", async () => {
    const repo = makeRepo({ "src/shared/lib/old.ts": "export const old=1" });
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "mkdir -p src/helpers && echo > src/helpers/x.ts" } });
    expect(await handleEvent(bash, repo.root)).toEqual({ kind: "allow" });
    expect(readState(repo.root, sessionFile("shell", "abc123"), z.object({ tree: z.string() }))).not.toBeNull();
    repo.write("src/helpers/x.ts", "\n");
    repo.write("src/shared/lib/raw.ts", "export const raw={a:1}");
    const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src-shape");
    const format = run.mock.calls.find(([, step]) => step.name === "prettier");
    expect(format?.[1].command.some((arg) => arg.endsWith("src/shared/lib/raw.ts"))).toBe(true);
  });

  it("lints a source file a shell command changed", async () => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) =>
      step.name === "eslint" && step.command.some((arg) => arg.endsWith("src/x.ts"))
        ? [{ rule: "@typescript-eslint/no-explicit-any", file: "src/x.ts", message: "Unexpected any." }]
        : [],
    );
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo 'export type X = any;' > src/x.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("src/x.ts", "export type X = any;\n");
    const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src/x.ts:1 @typescript-eslint/no-explicit-any");
  });

  it("a shell command that leaves an unused import does not block at post-tool", async () => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([{ rule: "@typescript-eslint/no-unused-vars", file: "src/shared/lib/x.ts", message: "'cn' is unused." }]);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo 'import { cn } from \"./cn\";' > src/shared/lib/x.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("src/shared/lib/x.ts", 'import { cn } from "./cn";\n');
    expect(await handleEvent({ ...bash, event: "post-tool" }, repo.root)).toEqual({ kind: "allow" });
  });

  it("skips files a git command made equal to HEAD", async () => {
    const files = Array.from({ length: 50 }, (_, index) => `src/shared/lib/value-${String(index)}.ts`);
    const repo = makeRepo(Object.fromEntries(files.map((file) => [file, "export const value = 1;\n"])));
    for (const file of files) repo.write(file, "export const value = 2;\n");
    repo.git("commit", "-qam", "Change every value");
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "git checkout -q HEAD~1" } });
    await handleEvent(bash, repo.root);
    repo.git("checkout", "-q", "HEAD~1");
    expect(await handleEvent({ ...bash, event: "post-tool" }, repo.root)).toEqual({ kind: "allow" });
    expect(readTouched(repo.root, "abc123")).toContain(files[0]);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs Fast on file edits and returns its remaining findings", async () => {
    const repo = makeRepo({ "src/shared/lib/x.ts": "export type Value = any;\n" });
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) =>
      step.name === "eslint" ? [{ rule: "@typescript-eslint/no-explicit-any", file: "src/shared/lib/x.ts", message: "Unexpected any." }] : [],
    );
    const outcome = await handleEvent(event(repo.root, "post-tool", "claude", { tool_input: { file_path: "src/shared/lib/x.ts" } }), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("no-explicit-any");
  });

  it("starts a missing task on Stop, then allows an unchanged tree without tools", async () => {
    const repo = makeRepo();
    const run = vi.spyOn(runner, "runTool");
    const stop = event(repo.root, "stop");
    expect(await handleEvent(stop, repo.root)).toEqual({ kind: "allow" });
    expect(await handleEvent(stop, repo.root)).toEqual({ kind: "allow" });
    expect(run).not.toHaveBeenCalled();
  });

  it("judges only the paths this session wrote", async () => {
    const repo = makeRepo();
    const linted = ["src/shared/lib/a.ts", "src/shared/lib/b.ts"];
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) =>
      step.name === "eslint"
        ? linted.filter((file) => step.command.some((arg) => arg.endsWith(file))).map((file) => ({ rule: "no-var", file, message: "Unexpected var." }))
        : [],
    );
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    await writeThroughHook(repo, "src/shared/lib/a.ts", "var a = 1;\nexport { a };\n");
    repo.write("src/shared/lib/b.ts", "var b = 1;\nexport { b };\n");
    const outcome = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.findings).toContainEqual(expect.objectContaining({ rule: "no-var", file: "src/shared/lib/a.ts" }));
    expect(outcome.findings?.map(({ file }) => file)).not.toContain("src/shared/lib/b.ts");
    expect(outcome.reason).not.toContain("src/shared/lib/b.ts");
  });

  it("passes when only another session changed files", async () => {
    const repo = makeRepo();
    const run = vi.spyOn(runner, "runTool");
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    repo.write("src/helpers/x.ts", "\n");
    expect(await handleEvent(event(repo.root, "stop"), repo.root)).toEqual({ kind: "allow" });
    expect(run).not.toHaveBeenCalled();
  });

  it("counts files a shell command changed as touched", async () => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo > src/helpers/x.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("src/helpers/x.ts", "\n");
    await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    const outcome = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src/helpers/x.ts");
  });

  it("lints and judges at Stop a file a failed shell command changed", async () => {
    const repo = makeRepo();
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo > src/helpers/x.ts && false" } });
    await handleEvent(bash, repo.root);
    repo.write("src/helpers/x.ts", "\n");
    const failure = { hook_event_name: "PostToolUseFailure", error: "Command exited with non-zero status code 1", is_interrupt: false };
    await handleEvent(event(repo.root, "pre-tool-bash", "claude", { ...failure, tool_input: { command: "echo > src/helpers/x.ts && false" } }), repo.root);
    expect(run.mock.calls.some(([, step]) => step.name === "eslint" && step.command.some((arg) => arg.endsWith("src/helpers/x.ts")))).toBe(true);
    const outcome = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src/helpers/x.ts");
  });

  it("records the paths of a Codex apply_patch", async () => {
    const repo = makeRepo({ "src/example.ts": "41\n" });
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit", "codex"), repo.root);
    repo.write("src/example.ts", "42\n");
    await handleEvent(event(repo.root, "post-tool", "codex"), repo.root);
    expect(readTouched(repo.root, "thr_123")).toEqual(new Set(["src/example.ts"]));
  });

  it("allows an event the harness ignores and starts no task", async () => {
    const repo = makeRepo();
    const notification = parseEvent("claude", { session_id: "abc123", cwd: repo.root, hook_event_name: "Notification" }, repo.root);
    expect(await handleEvent(notification, repo.root)).toEqual({ kind: "allow" });
    expect(readState(repo.root, taskFile("claude"), taskState)).toBeNull();
  });

  it("snapshots only before a Bash command, and leaves a command without a snapshot to Stop", async () => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const write = event(repo.root, "pre-tool-edit", "claude", { tool_name: "Write", tool_input: { file_path: "src/shared/lib/x.ts" } });
    expect(await handleEvent(write, repo.root)).toEqual({ kind: "allow" });
    expect(readState(repo.root, sessionFile("shell", "abc123"), z.object({ tree: z.string() }))).toBeNull();
    repo.write("src/helpers/x.ts", "\n");
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo > src/helpers/x.ts" } });
    expect(await handleEvent({ ...bash, event: "post-tool" }, repo.root)).toEqual({ kind: "allow" });
    const stop = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(stop.kind).toBe("block");
    expect(stop.reason).toContain("src/helpers/x.ts");
  });

  it.each([new Error("eslint crashed"), "eslint crashed"])("reports a check that crashed after a shell command as audit-failed (%s)", async (failure) => {
    const repo = makeRepo();
    vi.spyOn(fast, "fastGate").mockRejectedValue(failure);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo > src/shared/lib/x.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("src/shared/lib/x.ts", "export const x = 1;\n");
    const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(outcome).toMatchObject({ kind: "block", findings: [{ rule: "audit-failed", file: "", message: "eslint crashed" }] });
  });

  it("judges every change from the shell's copy of the task when the task file is gone", async () => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    await handleEvent(event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "ls" } }), repo.root);
    fs.rmSync(path.join(stateDir(repo.root), taskFile("claude")));
    repo.write("src/helpers/x.ts", "\n");
    const outcome = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src/helpers/x.ts");
  });

  it("judges what differs from HEAD when Stop finds neither a task nor a shell copy, then starts a task", async () => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    repo.write("src/helpers/x.ts", "\n");
    const outcome = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src/helpers/x.ts");
    expect(readState(repo.root, taskFile("claude"), taskState)).toMatchObject({ attempts: 1 });
  });

  it.each<Client>(["claude", "codex"])("delivers the public code index to %s at session start", async (client) => {
    const repo = makeRepo({ "src/modules/orders/index.ts": 'export { OrderList } from "./components/order-list";' });
    const outcome = await handleEvent(event(repo.root, "session-start", client), repo.root);
    expect(outcome.kind).toBe("allow");
    expect(outcome.context).toContain("## orders");
    expect(outcome.context).toContain("OrderList");
    expect(JSON.parse(renderResponse(client, "session-start", outcome).stdout)).toMatchObject({
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: outcome.context },
    });
  });
});
