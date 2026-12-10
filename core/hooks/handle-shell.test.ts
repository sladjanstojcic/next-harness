import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as runner from "../gates/run-tool.ts";
import { unlock } from "../lock.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { parseEvent, type Client } from "./event.ts";
import { handleEvent } from "./handle.ts";

afterEach(() => vi.restoreAllMocks());
function event(root: string, name: string, client: Client = "claude", extra: Record<string, unknown> = {}) {
  const raw: unknown = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", client, `${name}.json`), "utf8"));
  return parseEvent(client, { ...z.record(z.string(), z.unknown()).parse(raw), cwd: root, ...extra }, root);
}

describe("handleEvent after a shell command", () => {
  it("blocks a Bash change to a locked harness file until the user unlocks", async () => {
    const repo = makeRepo({ "tooling/harness/structure.ts": "export const limit = 1;\n" });
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "sed -i '' s/1/2/ tooling/harness/structure.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("tooling/harness/structure.ts", "export const limit = 2;\n");
    const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(run).not.toHaveBeenCalled();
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

  it("gives every post-shell step a timeout under the hook's 90 s", async () => {
    const repo = makeRepo();
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "touch src/shared/lib/a.ts" } });
    await handleEvent(bash, repo.root);
    repo.write("src/shared/lib/a.ts", "export const a = 1;\n");
    await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(run).toHaveBeenCalled();
    for (const [, step] of run.mock.calls) expect(step.timeoutMs).toBeLessThanOrEqual(60_000);
  });

  it("lints every source file one command changed in one run", async () => {
    const repo = makeRepo();
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const files = ["src/shared/lib/a.ts", "src/shared/lib/b.ts", "src/shared/lib/c.ts"];
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "touch src/shared/lib/a.ts src/shared/lib/b.ts src/shared/lib/c.ts" } });
    await handleEvent(bash, repo.root);
    for (const file of files) repo.write(file, "export const value = 1;\n");
    await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    const lints = run.mock.calls.filter(([, step]) => step.name === "eslint");
    expect(lints).toHaveLength(1);
    for (const file of files) expect(lints[0]?.[1].command.some((arg) => arg.endsWith(file))).toBe(true);
  });

  it("runs no lint when a command changed no source file", async () => {
    const repo = makeRepo();
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const bash = event(repo.root, "pre-tool-bash", "claude", { tool_input: { command: "echo notes > notes.md" } });
    await handleEvent(bash, repo.root);
    repo.write("notes.md", "notes\n");
    await handleEvent({ ...bash, event: "post-tool" }, repo.root);
    expect(run.mock.calls.filter(([, step]) => step.name === "eslint")).toEqual([]);
  });
});
