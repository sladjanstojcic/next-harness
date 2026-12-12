import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as runner from "../gates/run-tool.ts";
import { taskState } from "../gates/repair-budget.ts";
import { readState, sessionFile, writeState } from "../state/state-file.ts";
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
async function writeThroughHook(repo: RepoFixture, file: string, text: string, client: Client): Promise<void> {
  repo.write(file, text);
  await handleEvent(event(repo.root, "post-tool", "claude", { session_id: sessionOf(client), tool_input: { file_path: file } }), repo.root);
}

describe("handleEvent repairs", () => {
  it.each<Client>(["claude", "codex"])("blocks once, then gives up on identical reports for %s", async (client) => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit", client), repo.root);
    await writeThroughHook(repo, "src/helpers/x.ts", "\n", client);
    const stop = event(repo.root, "stop", client);
    const first = await handleEvent(stop, repo.root);
    expect(first.kind).toBe("block");
    const saved = readState(repo.root, taskFile(client), taskState)!;
    expect(saved).toMatchObject({ attempts: 1, lastReport: first.reason });
    for (let attempt = 0; attempt < 2; attempt++) {
      const outcome = await handleEvent(stop, repo.root);
      expect(outcome).toMatchObject({ kind: "allow-unresolved", message: `Checks still failing after 2 repairs:\n${first.reason}` });
      expect(JSON.parse(renderResponse(client, "stop", outcome).stdout)).toMatchObject({ systemMessage: outcome.message });
      expect(readState(repo.root, taskFile(client), taskState)).toEqual(saved);
    }
  });

  it.each<Client>(["claude", "codex"])("reports the third distinct failure and ends the turn for %s", async (client) => {
    const repo = makeRepo();
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit", client), repo.root);
    const stop = event(repo.root, "stop", client);
    for (const name of ["first", "second"]) {
      await writeThroughHook(repo, `src/helpers/${name}.ts`, "\n", client);
      const outcome = await handleEvent(stop, repo.root);
      expect(outcome.kind).toBe("block");
      expect(outcome.reason).toContain(`src/helpers/${name}.ts`);
    }
    const saved = readState(repo.root, taskFile(client), taskState)!;
    expect(saved.attempts).toBe(2);
    await writeThroughHook(repo, "src/helpers/third.ts", "\n", client);
    const outcome = await handleEvent(stop, repo.root);
    expect(outcome.kind).toBe("allow-unresolved");
    expect(outcome.message).toContain("Checks still failing after 2 repairs:");
    expect(outcome.message).toContain("src/helpers/third.ts");
    expect(outcome.message).toContain("src/shared/lib/");
    expect(readState(repo.root, taskFile(client), taskState)).toEqual(saved);
    const response = renderResponse(client, "stop", outcome);
    expect(response.exitCode).toBe(0);
    expect(JSON.parse(response.stdout)).toEqual(client === "codex" ? { continue: true, systemMessage: outcome.message } : { systemMessage: outcome.message });
  });

  it("resets repairs on every real Codex user prompt, even text matching the last report", async () => {
    const client: Client = "codex";
    const repo = makeRepo();
    await handleEvent(event(repo.root, "user-prompt-submit", "codex"), repo.root);
    const original = readState(repo.root, taskFile(client), taskState)!;
    const repairing = { ...original, attempts: 1, lastReport: "fix this report" };
    writeState(repo.root, taskFile(client), repairing);
    repo.write("src/shared/lib/x.ts", "export const value = 1;\n");
    await handleEvent(event(repo.root, "user-prompt-submit", "codex", { prompt: "fix this report" }), repo.root);
    expect(readState(repo.root, taskFile(client), taskState)).toMatchObject({ attempts: 0, lastReport: null });
    await handleEvent(event(repo.root, "user-prompt-submit", "codex", { prompt: "new task" }), repo.root);
    const next = readState(repo.root, taskFile(client), taskState)!;
    expect(next).toMatchObject({ attempts: 0, lastReport: null });
    expect(next.tree).not.toBe(original.tree);
  });
});
