import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makerkitRepo } from "../../testing/repos/makerkit-repo.ts";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { parseEvent } from "../hooks/event.ts";
import { handleEvent } from "../hooks/handle.ts";
import { isLocked } from "../lock.ts";
import { checkPath, resolveHarness } from "../path-check.ts";
import { initHarness } from "./init.ts";
import { PREPARE } from "./wiring.ts";

const template = path.resolve(import.meta.dirname, "../../../..");
const OFF = { force: false, starter: false };
const HARNESS_LINES = "tooling/harness\nharness.config.ts\n";

function unhooked(repo: RepoFixture): RepoFixture {
  repo.git("config", "--unset", "core.hooksPath");
  return repo;
}

describe("block 790f94: a project's formatter and linter leave the harness alone", () => {
  it("writes root .prettierignore (oxfmt) and .eslintignore (oxlint) for a Makerkit project, both allowed at the root", () => {
    const repo = unhooked(makerkitRepo());
    expect(initHarness(repo.root, OFF).ok).toBe(true);
    expect(repo.read(".prettierignore")).toBe(HARNESS_LINES);
    expect(repo.read(".eslintignore")).toBe(HARNESS_LINES);
    const harness = resolveHarness(repo.root);
    for (const file of [".prettierignore", ".eslintignore"]) expect(checkPath(file, harness), file).toEqual({ ok: true });
    expect(isLocked(".prettierignore", harness.config)).toBe(true);
  });

  it("keeps a real `prettier --list-different .` off tooling/harness and harness.config.ts in a Prettier consumer", () => {
    const repo = unhooked(
      makeRepo({
        "package.json": "{}\n",
        "harness.config.ts": "export default {workspaces:[{path:'.',shape:'next-modules'}]}\n",
        "tooling/harness/cli.ts": "export const a = {x:1}\n",
        "src/app/page.tsx": "export default function Page(){return null}\n",
      }),
    );
    expect(initHarness(repo.root, OFF).ok).toBe(true);
    const prettier = path.join(template, "node_modules/.bin/prettier");
    const listed = spawnSync(prettier, ["--list-different", "--no-config", "."], { cwd: repo.root, encoding: "utf8" }).stdout.split("\n");
    expect(listed).toContain("src/app/page.tsx");
    expect(listed).not.toContain("tooling/harness/cli.ts");
    expect(listed).not.toContain("harness.config.ts");
  });

  it("leaves the harness formatted and linted in the repository that develops it", () => {
    const repo = unhooked(makeRepo({ "package.json": "{}\n", "eslint.config.ts": 'export default harnessEslint({ root: ".", harness: "lint" });\n' }));
    expect(initHarness(repo.root, OFF).ok).toBe(true);
    expect(repo.read(".prettierignore")).toBe("pnpm-lock.yaml\nsrc/shared/ui\nsrc/backend/*.types.ts\nsrc/backend/*-types.ts\n.next\n");
    expect(fs.existsSync(path.join(repo.root, ".eslintignore"))).toBe(false);
  });
});

describe("a fresh clone gets the pre-push hook", () => {
  it("adds the prepare script when there is none, and asks for it beside an existing one", () => {
    const fresh = unhooked(makeRepo({ "package.json": "{}\n" }));
    const first = initHarness(fresh.root, OFF);
    expect((JSON.parse(fresh.read("package.json")) as { scripts: Record<string, string> }).scripts.prepare).toBe(PREPARE);
    expect(first.report).not.toContain('"prepare" script');
    const own = unhooked(makeRepo({ "package.json": JSON.stringify({ scripts: { prepare: "husky" } }) }));
    const second = initHarness(own.root, OFF);
    expect((JSON.parse(own.read("package.json")) as { scripts: Record<string, string> }).scripts.prepare).toBe("husky");
    expect(second.report).toContain(`Add to the root package.json "prepare" script, so a fresh clone gets the pre-push hook: ${PREPARE}`);
  });
});

describe("a Turborepo's cache stays out of git", () => {
  const MONOREPO = 'export default {\n  workspaces: [{ path: "apps/api", shape: "node-service" }],\n  root: { entries: ["apps", "turbo.json"] },\n};\n';
  const turbo = { "package.json": "{}\n", "turbo.json": "{}\n" };

  it("adds .turbo/ to the root .gitignore where turbo.json is, with an app at the root or without one", () => {
    const app = unhooked(makeRepo(turbo));
    expect(initHarness(app.root, OFF).report).toContain(
      ".gitignore: .next/, test-results/, reports/mutation/, .stryker-tmp/, tooling/harness/node_modules/, .playwright-mcp/, .turbo/\n",
    );
    const monorepo = unhooked(makeRepo({ ...turbo, "harness.config.ts": MONOREPO, "apps/api/package.json": "{}\n" }));
    expect(initHarness(monorepo.root, OFF).report).toContain("created .gitignore: tooling/harness/node_modules/, .playwright-mcp/, .turbo/\n");
    expect(monorepo.git("check-ignore", "--no-index", ".turbo/cache/a.json", "apps/api/.turbo/turbo-lint.log").trim().split("\n")).toHaveLength(2);
  });

  it("leaves a project without turbo.json, and one that ignores the folder already, as they are", () => {
    const plain = unhooked(makeRepo({ "package.json": "{}\n" }));
    expect(initHarness(plain.root, OFF).report).not.toContain(".turbo");
    const ignoring = unhooked(makeRepo({ ...turbo, ".gitignore": ".turbo\n" }));
    expect(initHarness(ignoring.root, OFF).report).toContain(
      "updated .gitignore: .next/, test-results/, reports/mutation/, .stryker-tmp/, tooling/harness/node_modules/, .playwright-mcp/\n",
    );
  });
});

describe("the Playwright MCP folder stays out of git", () => {
  it("adds .playwright-mcp/ to a root .gitignore that lacks it, and a second init changes nothing", () => {
    const repo = unhooked(makeRepo({ "package.json": "{}\n", ".gitignore": "/node_modules\n" }));
    expect(initHarness(repo.root, OFF).ok).toBe(true);
    const ignore = repo.read(".gitignore");
    expect(ignore.split("\n")).toContain(".playwright-mcp/");
    expect(initHarness(repo.root, OFF).report).toContain("unchanged .gitignore:");
    expect(repo.read(".gitignore")).toBe(ignore);
  });

  it("writes the root .gitignore once for an app at the root", () => {
    const repo = unhooked(makeRepo({ "package.json": "{}\n" }));
    const report = initHarness(repo.root, OFF).report;
    expect(report.split("\n").filter((line) => line.startsWith("created .gitignore:"))).toHaveLength(1);
  });

  it.each([
    ["package", { "src/index.ts": "export const notes = 1;\n" }],
    ["e2e", {}],
    ["pocketbase", {}],
  ])("ignores the folder at the root when the root workspace is a %s, which writes no .gitignore of its own", (shape, files) => {
    const config = `export default { workspaces: [{ path: ".", shape: "${shape}" }] };\n`;
    const repo = unhooked(makeRepo({ "package.json": "{}\n", ".gitignore": "/node_modules\n", "harness.config.ts": config, ...files }));
    expect(initHarness(repo.root, OFF).report).toContain("updated .gitignore: tooling/harness/node_modules/, .playwright-mcp/\n");
    expect(repo.git("check-ignore", "--no-index", ".playwright-mcp/console.log").trim()).toBe(".playwright-mcp/console.log");
  });

  it("gives no unknown-root finding for the tool's log after a shell command once init ignored the folder", async () => {
    const repo = unhooked(makeRepo({ "package.json": "{}\n" }));
    expect(initHarness(repo.root, OFF).ok).toBe(true);
    const input = { hook_event_name: "PreToolUse", session_id: "notes", cwd: repo.root, tool_name: "Bash", tool_input: { command: "ls" } };
    const bash = parseEvent("claude", input, repo.root);
    await handleEvent(bash, repo.root);
    repo.write(".playwright-mcp/console.log", "ready\n");
    expect(await handleEvent({ ...bash, event: "post-tool" }, repo.root)).toEqual({ kind: "allow" });
  });
});
