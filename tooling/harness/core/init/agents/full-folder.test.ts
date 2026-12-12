import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeRepo } from "../../../testing/temp-repo.ts";
import { audit } from "../../audit/audit.ts";
import { parseEvent } from "../../hooks/event.ts";
import { checkGuards } from "../../hooks/guards.ts";
import { checkPath } from "../../path-check.ts";
import { initHarness } from "../init.ts";
import { fullFolderSteps } from "./full-folder.ts";
import * as guides from "./guides.ts";

const claude = ".claude/skills/full-folder/SKILL.md";
const codex = ".agents/skills/full-folder/SKILL.md";
const options = { force: false, starter: false };

describe("the full-folder skill", () => {
  it("installs the guide for both clients, leaves it alone on a rerun and refreshes an older copy", () => {
    const repo = makeRepo({ "package.json": "{}" });
    repo.git("config", "--unset", "core.hooksPath");
    const first = initHarness(repo.root, options);
    expect(first.ok).toBe(true);
    for (const file of [claude, codex]) expect(first.report).toContain(`created ${file}: full-folder skill`);
    const text = repo.read(claude);
    expect(repo.read(codex)).toBe(text);
    expect(text).toMatch(/^---\nname: full-folder\ndescription: .*10 source files.*folder-size.*folder-suffix-sibling.*one-file-folder.*\n---\n/);
    const guide = guides.readGuide("full-folder").replace(/\r\n/g, "\n");
    expect(text.endsWith(`${guide}\n`)).toBe(true);
    expect(repo.read("AGENTS.md")).toContain("the `full-folder` skill");

    const second = initHarness(repo.root, options);
    for (const file of [claude, codex]) expect(second.report).toContain(`unchanged ${file}: full-folder skill`);
    repo.write(codex, text.replace(guide, "Earlier instructions"));
    const update = initHarness(repo.root, options);
    expect(update.report).toContain(`updated ${codex}: full-folder skill`);
    expect(update.report).toContain(`unchanged ${claude}: full-folder skill`);
    expect(repo.read(codex)).toBe(text);
  });

  it("writes LF from a CRLF guide and schedules no writes on a rerun", () => {
    const repo = makeRepo();
    const guide = vi.spyOn(guides, "readGuide").mockReturnValue("# Split\r\n\r\nBy topic.");
    try {
      for (const step of fullFolderSteps(repo.root)) step.apply?.();
      const rerun = fullFolderSteps(repo.root);
      for (const file of [claude, codex]) {
        const step = rerun.find(({ target }) => target === file);
        expect(step?.status).toBe("unchanged");
        expect(step?.apply).toBeUndefined();
        expect(repo.read(file)).toContain("# Split\n\nBy topic.\n");
      }
    } finally {
      guide.mockRestore();
    }
  });

  it("preserves a project's own skill and does not write through a linked skill folder", () => {
    const repo = makeRepo({ "package.json": "{}", [claude]: "# Project skill\n", ".agents/skills/other/notes.md": "" });
    repo.git("config", "--unset", "core.hooksPath");
    fs.symlinkSync("other", path.join(repo.root, ".agents/skills/full-folder"));
    const result = initHarness(repo.root, options);
    for (const file of [claude, codex]) expect(result.report).toContain(`kept ${file}:`);
    expect(repo.read(claude)).toBe("# Project skill\n");
    expect(fs.existsSync(path.join(repo.root, codex))).toBe(false);
  });

  it("accepts generated and project skills in the audit and both write guards", () => {
    const files = [claude, codex, ".agents/skills/custom/SKILL.md", ".agents/skills/custom/references/notes.md"];
    const { root } = makeRepo(Object.fromEntries(files.map((file) => [file, ""])), { agents: true, stack: true });
    const event = { session_id: "s", cwd: root, hook_event_name: "PreToolUse" };
    expect(audit(root)).toEqual([]);
    for (const file of [...files, ".agents/skills/full-folder/extra.ts"]) {
      expect(checkPath(file)).toEqual({ ok: true });
      const patch = `*** Begin Patch\n*** Add File: ${file}\n+guide\n*** End Patch`;
      expect(checkGuards(parseEvent("claude", { ...event, tool_name: "Write", tool_input: { file_path: file, content: "guide" } }, root), root)).toBeNull();
      expect(checkGuards(parseEvent("codex", { ...event, tool_name: "apply_patch", tool_input: { command: patch } }, root), root)).toBeNull();
    }
  });

  it("keeps unrelated files outside named skill folders out of .agents", () => {
    for (const file of [".agents/settings.json", ".agents/skills/SKILL.md"]) expect(checkPath(file)).toMatchObject({ rule: "unknown-root" });
  });
});
