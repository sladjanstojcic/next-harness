import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as runner from "../gates/run-tool.ts";
import { parseEvent } from "../hooks/event.ts";
import { handleEvent } from "../hooks/handle.ts";
import type { RepoFixture } from "../../testing/temp-repo.ts";
import { CODE, KIT_CODE, kitRepo } from "./kit-repo.fixture.ts";

// A command formats and lints the files it changed; the fixture repositories have no tools installed.
beforeEach(() => vi.spyOn(runner, "runTool").mockResolvedValue([]));
afterEach(() => {
  vi.restoreAllMocks();
});

/** The kit files one shell command is reported for: the hook runs before and after `command`. */
async function changedBy(repo: RepoFixture, command: () => void): Promise<string[]> {
  const bash = parseEvent(
    "claude",
    { session_id: "s", cwd: repo.root, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "sed -i" } },
    repo.root,
  );
  await handleEvent(bash, repo.root);
  command();
  const outcome = await handleEvent({ ...bash, event: "post-tool" }, repo.root);
  return (outcome.findings ?? []).filter((finding) => finding.rule === "kit-change").map((finding) => finding.file);
}

describe("a shell command that changes a kit file", () => {
  it("is blocked for the kit's code, uncommitted or committed in the same command", async () => {
    const repo = kitRepo();
    expect(await changedBy(repo, () => repo.write(CODE, "export const kit = 2;\n"))).toEqual([CODE]);
    repo.git("checkout", "--", CODE);
    const commit = (): void => {
      repo.write("app/config/auth.ts", "export const auth = 'ours';\n");
      repo.git("commit", "-qam", "Change the kit's auth");
    };
    expect(await changedBy(repo, commit)).toEqual(["app/config/auth.ts"]);
  });

  it("passes for a free file and the lockfile an install rewrites", async () => {
    const repo = kitRepo();
    const command = (): void => {
      repo.write("app/i18n/en.json", '{ "hello": "Zdravo" }\n');
      repo.write("pnpm-lock.yaml", "lockfileVersion: '9.1'\n");
    };
    expect(await changedBy(repo, command)).toEqual([]);
  });

  it("passes a restore to the kit's version and the discard of an uncommitted edit", async () => {
    const repo = kitRepo();
    repo.write(CODE, "export const kit = 'ours';\n");
    repo.git("commit", "-qam", "An approved change");
    fs.writeFileSync(path.join(repo.root, CODE), "export const kit = 'approved, uncommitted';\n");
    expect(await changedBy(repo, () => repo.git("checkout", "--", CODE))).toEqual([]);
    expect(repo.read(CODE)).toBe("export const kit = 'ours';\n");
    expect(await changedBy(repo, () => repo.git("checkout", "kit", "--", CODE))).toEqual([]);
    expect(repo.read(CODE)).toBe(KIT_CODE);
  });

  it("passes a merge of the kit's update", async () => {
    const repo = kitRepo();
    repo.git("checkout", "-q", "kit");
    repo.write(CODE, "export const kit = 3;\n");
    repo.git("commit", "-qam", "Kit update");
    repo.git("checkout", "-q", "main");
    expect(await changedBy(repo, () => repo.git("merge", "-q", "--no-edit", "kit"))).toEqual([]);
  });
});
