import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../config.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { parseEvent } from "../hooks/event.ts";
import { handleEvent } from "../hooks/handle.ts";
import { renderResponse } from "../hooks/respond.ts";
import { CODE, FREE, kitRepo } from "./kit-repo.fixture.ts";
import { isKitFree } from "./kit-code.ts";

const writeOf = (root: string, file: string) =>
  parseEvent(
    "claude",
    { session_id: "s", cwd: root, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(root, file), content: "" } },
    root,
  );

it("refuses the kit setting without an upstream list", () => {
  const kit = 'kit: { free: [], changes: "docs/kit-changes.md", ref: "upstream/main" }';
  const repo = makeRepo({ "harness.config.ts": `export default { workspaces: [{ path: ".", shape: "next-modules" }], ${kit} };\n` });
  expect(() => loadConfig(repo.root)).toThrow("harness.config.ts: kit needs an upstream list; set `upstream` first");
});

describe("kit.free globs", () => {
  it.each([
    ["app/i18n/de/common.json", true],
    ["app/config/site.ts", true],
    ["app/config/auth.ts", false],
    ["app/[locale]/(marketing)/page.tsx", true],
    ["app/l/(marketing)/page.tsx", false],
    ["README.md", true],
    [".github/docs/guide.md", true],
    ["app/code.ts", false],
  ])("judge %s free: %s", (file, free) => {
    expect(isKitFree(file, FREE)).toBe(free);
  });
});

describe("a write to a kit file", () => {
  it("passes in kit.free and asks the owner for the kit's code", async () => {
    const repo = kitRepo();
    expect(await handleEvent(writeOf(repo.root, "app/i18n/en.json"), repo.root)).toEqual({ kind: "allow" });
    for (const file of [CODE, "app/config/auth.ts"]) {
      const outcome = await handleEvent(writeOf(repo.root, file), repo.root);
      expect(outcome).toMatchObject({ kind: "ask", guard: "kit-code" });
      expect(outcome.reason).toContain(`This changes the kit's code: ${file}.`);
    }
  });

  it("asks through a Codex patch, which Codex cannot ask, so it is denied with the reason", async () => {
    const repo = kitRepo();
    const command = `*** Begin Patch\n*** Update File: ${CODE}\n@@\n-export const kit = 1;\n+export const kit = 2;\n*** End Patch`;
    const event = parseEvent(
      "codex",
      { session_id: "s", cwd: repo.root, hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command } },
      repo.root,
    );
    const outcome = await handleEvent(event, repo.root);
    expect(outcome.kind).toBe("ask");
    const response = renderResponse("codex", "pre-tool", outcome);
    expect(response.exitCode).toBe(2);
    expect(response.stderr).toContain("stop and ask the owner");
  });

  it("passes without the kit setting, as before it", async () => {
    const repo = kitRepo(false);
    expect(await handleEvent(writeOf(repo.root, CODE), repo.root)).toEqual({ kind: "allow" });
  });
});
