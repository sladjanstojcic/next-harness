import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../../../testing/temp-repo.ts";
import { parseEvent } from "../../hooks/event.ts";
import { checkGuards } from "../../hooks/guards.ts";
import { checkPath } from "../../path-check.ts";
import { initHarness } from "../init.ts";
import { readGuide } from "./guides.ts";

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
    expect(text.endsWith(`${readGuide("full-folder")}\n`)).toBe(true);
    expect(repo.read("AGENTS.md")).toContain("the `full-folder` skill");

    const second = initHarness(repo.root, options);
    for (const file of [claude, codex]) expect(second.report).toContain(`unchanged ${file}: full-folder skill`);
    repo.write(codex, text.replace(readGuide("full-folder"), "Earlier instructions"));
    const update = initHarness(repo.root, options);
    expect(update.report).toContain(`updated ${codex}: full-folder skill`);
    expect(update.report).toContain(`unchanged ${claude}: full-folder skill`);
    expect(repo.read(codex)).toBe(text);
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

  it("allows both writes through the layout and hooks without opening .agents to unrelated files", () => {
    const { root } = makeRepo();
    const event = { session_id: "s", cwd: root, hook_event_name: "PreToolUse" };
    const patch = `*** Begin Patch\n*** Add File: ${codex}\n+guide\n*** End Patch`;
    expect(checkGuards(parseEvent("claude", { ...event, tool_name: "Write", tool_input: { file_path: claude, content: "guide" } }, root), root)).toBeNull();
    expect(checkGuards(parseEvent("codex", { ...event, tool_name: "apply_patch", tool_input: { command: patch } }, root), root)).toBeNull();
    for (const file of [claude, codex]) expect(checkPath(file)).toEqual({ ok: true });
    expect(checkPath(".agents/skills/full-folder/extra.ts")).toMatchObject({ rule: "unknown-root" });
  });
});
