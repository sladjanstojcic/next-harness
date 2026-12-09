import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as runner from "../gates/run-tool.ts";
import { taskState } from "../gates/repair-budget.ts";
import { unlock } from "../lock.ts";
import { readState, sessionFile } from "../state/state-file.ts";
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

  it("blocks a Bash change to a locked harness file until the user unlocks", async () => {
    const repo = makeRepo({ "tooling/harness/structure.ts": "export const limit = 1;\n" });
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "sed -i '' s/1/2/ tooling/harness/structure.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("tooling/harness/structure.ts", "export const limit = 2;\n");
    const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("harness-lock");
    expect(outcome.reason).toContain("pnpm harness:unlock");
    unlock(repo.root);
    await handleEvent(bash, repo.root);
    repo.write("tooling/harness/structure.ts", "export const limit = 3;\n");
    expect(await handleEvent({ ...bash, event: "post-tool" }, repo.root)).toEqual({ kind: "allow" });
  });

  it("blocks a locked file edited and committed in one Bash command, compared with the HEAD before the command", async () => {
    const repo = makeRepo({ "eslint.config.ts": "export default [];\n" });
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "sed -i '' s/]/1]/ eslint.config.ts && git commit -am x" } });
    let edits = 0;
    const run = async (): Promise<Awaited<ReturnType<typeof handleEvent>>> => {
      await handleEvent(bash, repo.root);
      repo.write("eslint.config.ts", `export default [${String(++edits)}];\n`);
      repo.git("commit", "-qam", "Edit the lint config");
      return handleEvent({ ...bash, event: "post-tool" }, repo.root);
    };
    const locked = await run();
    expect(locked.kind).toBe("block");
    expect(locked.reason).toContain("eslint.config.ts:1 harness-lock");
    unlock(repo.root);
    expect(await run()).toEqual({ kind: "allow" });
  });

  it("allows a Bash command that restores an edited locked file to its committed version, locked or not", async () => {
    const repo = makeRepo({ "eslint.config.ts": "export default [];\n" });
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "git checkout -- eslint.config.ts" } });
    const restore = async (): Promise<Awaited<ReturnType<typeof handleEvent>>> => {
      repo.write("eslint.config.ts", "export default [1];\n");
      await handleEvent(bash, repo.root);
      repo.git("checkout", "--", "eslint.config.ts");
      return handleEvent({ ...bash, event: "post-tool" }, repo.root);
    };
    expect(await restore()).toEqual({ kind: "allow" });
    unlock(repo.root);
    expect(await restore()).toEqual({ kind: "allow" });
  });

  it("keeps shell snapshots per session, so a parallel agent's command does not hide this agent's changes", async () => {
    const repo = makeRepo();
    const mine = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo > src/helpers/mine.ts" } });
    const theirs = event(repo.root, "pre-tool-bash", "claude", { session_id: "other", tool_input: { command: "ls" } });
    await handleEvent(mine, repo.root);
    repo.write("src/helpers/mine.ts", "\n");
    await handleEvent(theirs, repo.root);
    const outcome = await handleEvent({ ...mine, event: "post-tool" }, repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src/helpers/mine.ts");
    expect(await handleEvent({ ...theirs, event: "post-tool" }, repo.root)).toEqual({ kind: "allow" });
  });

  it("audits Bash changes without running a formatter or linter", async () => {
    const repo = makeRepo({ "src/shared/lib/old.ts": "export const old=1" });
    const run = vi.spyOn(runner, "runTool");
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "mkdir -p src/helpers && echo > src/helpers/x.ts" } });
    expect(await handleEvent(bash, repo.root)).toEqual({ kind: "allow" });
    expect(readState(repo.root, sessionFile("shell", "abc123"), z.object({ tree: z.string() }))).not.toBeNull();
    repo.write("src/helpers/x.ts", "\n");
    repo.write("src/shared/lib/raw.ts", "export const raw={a:1}");
    const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src-shape");
    expect(repo.read("src/shared/lib/raw.ts")).toBe("export const raw={a:1}");
    expect(run).not.toHaveBeenCalled();
  });

  it.each(["move", "delete"])("audits a Bash %s and still reports an invalid destination", async (operation) => {
    const source = "src/modules/a/server/get-a.ts";
    const repo = makeRepo({ [source]: 'import "server-only"; export const value = 1;' });
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "mv src/modules/a/server/get-a.ts src/utils/get-a.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("src/utils/get-a.ts", operation === "move" ? repo.read(source) : "export const value = 1;");
    repo.remove(source);
    const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.reason).toContain("src/utils/get-a.ts:1 src-shape");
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

  it("judges at Stop a file a failed shell command changed", async () => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo > src/helpers/x.ts && false" } });
    await handleEvent(bash, repo.root);
    repo.write("src/helpers/x.ts", "\n");
    const failure = { hook_event_name: "PostToolUseFailure", error: "Command exited with non-zero status code 1", is_interrupt: false };
    await handleEvent(event(repo.root, "pre-tool-bash", "claude", { ...failure, tool_input: { command: "echo > src/helpers/x.ts && false" } }), repo.root);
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
