import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { BLOCK_END, BLOCK_START } from "./agents/agents-block.ts";
import { PRE_PUSH } from "./wiring.ts";

const cli = path.resolve(import.meta.dirname, "../../cli.ts");

describe("the init command", () => {
  it("runs from the CLI and rejects unknown flags", () => {
    const repo = makeRepo({ "package.json": "{}" });
    repo.git("config", "--unset", "core.hooksPath");
    const run = (...args: string[]) => spawnSync(process.execPath, [cli, "init", ...args], { cwd: repo.root, encoding: "utf8", timeout: 20_000 });
    const ok = run();
    expect([ok.status, ok.stderr]).toEqual([0, ""]);
    expect(ok.stdout).toContain("created .githooks/pre-push: runs the CI gate");
    const bad = run("--yes");
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("init [--force] [--codex-user]");
  });

  it.each([[[]], [["--codex-user"]]])("prints the repair path as its last line on an update, with flags %j", (flags) => {
    const repair =
      "The harness changed. On this update branch, run node tooling/harness/cli.ts check ci and give its findings to an agent; merge the branch when the gate passes.";
    const repo = makeRepo({ "package.json": "{}", ".githooks/pre-push": PRE_PUSH, "AGENTS.md": `${BLOCK_START}\nold rules\n${BLOCK_END}\n` });
    repo.git("config", "--unset", "core.hooksPath");
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "init-home-"));
    const run = spawnSync(process.execPath, [cli, "init", ...flags], {
      cwd: repo.root,
      encoding: "utf8",
      timeout: 20_000,
      env: { ...process.env, HOME: home },
    });
    fs.rmSync(home, { recursive: true, force: true });
    const lines = run.stdout.trimEnd().split("\n");
    expect([run.status, lines.at(-1)]).toEqual([0, repair]);
    expect(lines.filter((line) => line === repair)).toHaveLength(1);
    expect(lines.some((line) => line.startsWith("Codex user hooks:"))).toBe(flags.length > 0);
  });
});
