import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";

describe("the init command", () => {
  it("runs from the CLI and rejects unknown flags", () => {
    const repo = makeRepo({ "package.json": "{}" });
    repo.git("config", "--unset", "core.hooksPath");
    const cli = path.resolve(import.meta.dirname, "../../cli.ts");
    const run = (...args: string[]) => spawnSync(process.execPath, [cli, "init", ...args], { cwd: repo.root, encoding: "utf8", timeout: 20_000 });
    const ok = run();
    expect([ok.status, ok.stderr]).toEqual([0, ""]);
    expect(ok.stdout).toContain("created .githooks/pre-push: runs the CI gate");
    const bad = run("--yes");
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("init [--force] [--codex-user]");
  });
});
