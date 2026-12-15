import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { runTool } from "../../core/gates/run-tool.ts";
import { resolveHarness } from "../../core/path-check.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { templateRepo } from "../../testing/template-repo.ts";
import { vitestLists } from "./vitest-list.ts";

const VITEST = 'import { harnessVitest } from "./tooling/harness/presets/vitest.ts";\n\nexport default harnessVitest();\n';
const TEST = 'import { expect, it } from "vitest";\n\nit("adds", () => {\n  expect(1 + 1).toBe(2);\n});\n';
const PLAYWRIGHT = 'import { test } from "@playwright/test";\n\ntest("signs in", async ({ page }) => {\n  await page.goto("/");\n});\n';
const IN_SRC = "src/modules/pricing/domain/price.test.ts";

const lists = (root: string) => vitestLists(root, resolveHarness(root));

describe("tests the workspace's Vitest does not include", () => {
  it("reports each unit test Vitest leaves out, and no browser, type or harness test", async () => {
    const repo = templateRepo({
      "vitest.config.ts": VITEST,
      [IN_SRC]: TEST,
      "test/price.test.ts": TEST,
      "test/view.test.tsx": TEST,
      "test/view.test-d.tsx": "",
      "test/view.fixture.ts": "",
      "e2e/sign-in.test.ts": PLAYWRIGHT,
      "tooling/harness/presets/vitest.test.ts": TEST,
    });
    const step = lists(repo.root).get("")?.[0];
    if (step === undefined) throw new Error("the workspace has no step");
    const found = await runTool(repo.root, step);
    expect(found.map(({ rule, file }) => ({ rule, file }))).toEqual([
      { rule: "test-not-run", file: "test/price.test.ts" },
      { rule: "test-not-run", file: "test/view.test.tsx" },
    ]);
    expect(found[0]?.message).toBe("Vitest does not include this test, so no test step runs it. Put it beside its source in src/.");
  }, 120_000);

  it("finds nothing when Vitest includes every unit test and its config prints a banner", async () => {
    const repo = templateRepo({ "vitest.config.ts": `console.log("Loading notes");\n${VITEST}`, [IN_SRC]: TEST });
    const step = lists(repo.root).get("")?.[0];
    if (step?.reportFile === undefined) throw new Error("the workspace has no report");
    expect(await runTool(repo.root, step)).toEqual([]);
    expect(fs.existsSync(step.reportFile)).toBe(false);
  }, 120_000);

  it("reports a legacy unit test in e2e/ when the shape has no browser folder", async () => {
    const file = "e2e/sign-in.test.ts";
    const repo = templateRepo({
      "vitest.config.ts": VITEST,
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "node-client-server" }], legacy: "tooling/harness-legacy.json" };\n',
      "tooling/harness-legacy.json": JSON.stringify({ version: 1, files: [file] }),
      [file]: TEST,
      "src/shared/count.test.ts": TEST,
    });
    const step = lists(repo.root).get("")?.[0];
    if (step === undefined) throw new Error("the workspace has no step");
    expect(await runTool(repo.root, step)).toEqual([expect.objectContaining({ rule: "test-not-run", file })]);
  }, 120_000);

  it("reports a whole suite outside src/ even when the preset passes with no tests", async () => {
    const repo = templateRepo({
      "vitest.config.ts": VITEST.replace("harnessVitest()", "harnessVitest({ integration: false })"),
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "node-client-server", test: "test" }] };\n',
      "test/price.test.ts": TEST,
      "src/client/app/socket.int.test.ts": TEST,
    });
    const step = lists(repo.root).get("")?.[0];
    if (step === undefined) throw new Error("the workspace has no step");
    expect((await runTool(repo.root, step)).map(({ file }) => file)).toEqual(["test/price.test.ts"]);
  }, 120_000);

  it("checks database tests against their own Vitest mode without accepting unrelated omissions", async () => {
    const db = "src/account.db.test.ts";
    const repo = templateRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "makerkit-feature" }] };',
      "package.json": JSON.stringify({ scripts: { "test:db": "vitest run --mode db" } }),
      "vitest.config.ts": `export default ({ mode }) => ({ test: { include: mode === "db" ? ["${db}", "src/stray.test.ts"] : ["src/price.test.ts"] } })`,
      "src/price.test.ts": TEST,
      "src/stray.test.ts": TEST,
      [db]: "throw new Error('Never execute database tests during discovery');",
      "src/missing.db.test.ts": TEST,
    });
    const steps = lists(repo.root).get("");
    if (!steps) throw new Error("the workspace has no step");
    const found = [];
    for (const step of steps) found.push(...(await runTool(repo.root, step)));
    expect(found.map(({ file }) => file).sort()).toEqual(["src/missing.db.test.ts", "src/stray.test.ts"]);
  }, 120_000);

  it.each(["", "vitest run --mode db src/only.test.ts"])("keeps database tests in the default check without a full db command (%s)", (script) => {
    const file = "src/account.db.test.ts";
    const repo = makeRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "makerkit-feature" }] };',
      "package.json": JSON.stringify({ scripts: { "test:db": script } }),
      [file]: TEST,
    });
    const steps = lists(repo.root).get("");
    expect(steps).toHaveLength(1);
    expect(steps?.[0]?.findings("[]", 0)).toEqual([expect.objectContaining({ rule: "test-not-run", file })]);
  });

  it("names the source folders in an app without src/", () => {
    const repo = makeRepo({ "app/page.tsx": "", "test/price.test.ts": TEST });
    const step = lists(repo.root).get("")?.[0];
    expect(step?.findings("[]", 0)[0]?.message).toContain("in app/, modules/ or shared/.");
  });

  it("leaves the runner to report a failed list and rejects a malformed list", () => {
    const repo = makeRepo({ "test/price.test.ts": TEST });
    const step = lists(repo.root).get("")?.[0];
    expect(step?.findings("[]", 1)).toEqual([]);
    expect(() => step?.findings("{}", 0)).toThrow();
  });

  it.each([
    ["missing", "console.log('[]')"],
    ["invalid JSON", "require('node:fs').writeFileSync(process.argv[1], '{')"],
    ["invalid entry", "require('node:fs').writeFileSync(process.argv[1], '[{}]')"],
    ["failed command", "require('node:fs').writeFileSync(process.argv[1], '[]'); process.exit(1)"],
  ])("fails and removes the list when the report is unusable (%s)", async (_reason, script) => {
    const repo = makeRepo({ [IN_SRC]: TEST });
    const step = lists(repo.root).get("")?.[0];
    if (step?.reportFile === undefined) throw new Error("the workspace has no report");
    expect(lists(repo.root).get("")?.[0]?.reportFile).not.toBe(step.reportFile);
    const command = [process.execPath, "-e", script, step.reportFile];
    const found = await runTool(repo.root, { ...step, command });
    expect(found.map(({ rule }) => rule)).toEqual(["test-not-run-failed"]);
    expect(found[0]?.message).not.toContain(step.reportFile);
    expect(fs.existsSync(step.reportFile)).toBe(false);
    expect(step.included).toBeNull();
  });

  it("ignores a workspace's own test script, lint-only shapes and workspaces without unit tests", () => {
    const repo = makeRepo({
      "harness.config.ts": `export default { workspaces: [
        { path: ".", shape: "next-modules" },
        { path: "apps/web", shape: "next-modules", test: "test" },
        { path: "apps/e2e", shape: "e2e" },
        { path: "pocketbase", shape: "pocketbase" },
        { path: "api", shape: "node-service" },
      ] };`,
      "e2e/sign-in.test.ts": PLAYWRIGHT,
      "apps/web/test/price.test.ts": TEST,
      "apps/e2e/tests/sign-in.test.ts": PLAYWRIGHT,
      "pocketbase/tests/setup.test.ts": TEST,
      "api/src/server.int.test.ts": TEST,
    });
    expect(lists(repo.root).size).toBe(0);
  });

  it("leaves a nested workspace's tests to that workspace", () => {
    const repo = makeRepo({
      "package.json": "{}\n",
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "next-modules" }, { path: "packages/notes", shape: "package" }] };\n',
      "packages/notes/package.json": "{}\n",
      "packages/notes/src/note.ts": "export const note = 1;\n",
      "packages/notes/test/note.test.ts": TEST,
    });
    const steps = lists(repo.root);
    expect([...steps.keys()]).toEqual(["packages/notes"]);
    expect(
      steps
        .get("packages/notes")?.[0]
        ?.findings("[]", 0)
        .map(({ file }) => file),
    ).toEqual(["test/note.test.ts"]);
  });
});
