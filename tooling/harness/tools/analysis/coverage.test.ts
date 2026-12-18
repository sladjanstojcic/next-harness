import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Finding } from "../../core/audit/finding.ts";
import { runTool, type FailedStep, type SkippedStep, type ToolStep } from "../../core/gates/run-tool.ts";
import { resolveHarness } from "../../core/path-check.ts";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { templateRepo } from "../../testing/template-repo.ts";
import { toolWorkspaces, type WorkspaceTools } from "../index.ts";
import { changedTestedSources, coverage, coverageStep } from "./coverage.ts";

const PRICE = "src/modules/pricing/domain/price.ts";
const PRICE_TEST = "src/modules/pricing/domain/price.test.ts";
const VITEST = 'import { harnessVitest } from "./tooling/harness/presets/vitest.ts";\n\nexport default harnessVitest();\n';
const price = "export function price(amount: number, member: boolean): number {\n  if (member) return amount * 0.9;\n  return amount;\n}\n";
const priceTest = (cases: string): string =>
  `import { expect, it } from "vitest";\nimport { price } from "./price";\n\nit("prices an order", () => {\n${cases}});\n`;
const SIGN_IN = "e2e/sign-in.ts";
const SIGN_IN_TEST = "e2e/sign-in.test.ts";
const BELOW = "The changed files' tests run 50 % of this file's branches; at least 80 % is required.";
const FAILED = "A test of a changed file failed; the test step lists it.";

const step = (root: string, change = (group: WorkspaceTools) => group): ToolStep | SkippedStep | FailedStep => {
  const [group] = toolWorkspaces(root, resolveHarness(root).workspaces);
  if (group === undefined) throw new Error("the fixture has no workspace");
  const [first] = coverageStep(root, change(group));
  if (first === undefined) throw new Error("the workspace has no coverage step");
  return first;
};

const run = async (root: string): Promise<Finding[]> => {
  const measured = step(root);
  if ("skipped" in measured) throw new Error(measured.skipped);
  if ("finding" in measured) throw new Error(measured.finding.message);
  return runTool(root, measured);
};

const missingProvider = (vitest: string): FailedStep => ({
  name: "branch-coverage",
  finding: {
    rule: "branch-coverage-failed",
    file: "package.json",
    message: `@vitest/coverage-v8 is not installed, so the branch coverage of the changed files with a test was not measured. It must have exactly the version of this workspace's Vitest; this command installs that one: \`pnpm add -D @vitest/coverage-v8@${vitest}\`.`,
  },
});

/** A remote whose main is the fixture's first commit, and a feature branch on top that holds `files`. */
function onFeature(repo: RepoFixture, files: Record<string, string>): void {
  const remote = path.join(path.dirname(repo.root), "origin.git");
  repo.git("init", "-q", "--bare", remote);
  repo.git("remote", "add", "origin", remote);
  repo.git("push", "-q", "origin", "HEAD:refs/heads/main");
  repo.git("fetch", "-q", "origin");
  repo.git("checkout", "-q", "-b", "feature");
  for (const [file, text] of Object.entries(files)) repo.write(file, text);
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "feature");
}

describe("branch coverage of changed files", () => {
  it("skips without a merge base", () => {
    const repo = templateRepo({ [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    expect(step(repo.root)).toEqual({ name: "branch-coverage", skipped: "no merge base" });
  });

  it("skips without changed files that have a test", () => {
    const repo = templateRepo();
    onFeature(repo, { [PRICE]: price });
    expect(step(repo.root)).toEqual({ name: "branch-coverage", skipped: "no changed files with a test" });
  });

  it("fails a workspace with a changed tested file but without the coverage package, naming its Vitest's version", () => {
    const repo = makeRepo({
      "package.json": '{ "name": "notes" }\n',
      "node_modules/vitest/package.json": '{ "name": "vitest", "version": "5.0.3" }\n',
    });
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    expect(step(repo.root)).toEqual(missingProvider("5.0.3"));
  });

  it("skips a workspace without the coverage package when no tested file changed", () => {
    const repo = makeRepo({ "package.json": '{ "name": "notes" }\n' });
    onFeature(repo, { [PRICE]: price });
    expect(step(repo.root)).toEqual({ name: "branch-coverage", skipped: "no changed files with a test" });
  });

  it("fails a workspace whose coverage package sits only above the git root, as init still asks for it there", () => {
    const repo = makeRepo({ "package.json": '{ "name": "notes" }\n' });
    const above = path.join(path.dirname(repo.root), "node_modules/@vitest/coverage-v8");
    fs.mkdirSync(above, { recursive: true });
    fs.writeFileSync(path.join(above, "package.json"), '{ "name": "@vitest/coverage-v8", "version": "5.1.0" }\n');
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    expect(step(repo.root)).toEqual(missingProvider("5.1.0"));
  });

  it("has no step in a workspace whose unit tests the gate does not run", () => {
    const repo = templateRepo();
    const [group] = toolWorkspaces(repo.root, resolveHarness(repo.root).workspaces);
    if (group === undefined) throw new Error("the fixture has no workspace");
    expect(coverageStep(repo.root, { ...group, workspace: { ...group.workspace, shape: "pocketbase" } })).toEqual([]);
  });

  it("skips a workspace with its own test script", () => {
    const repo = templateRepo();
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    expect(step(repo.root, (group) => ({ ...group, workspace: { ...group.workspace, test: "test" } }))).toEqual({
      name: "branch-coverage",
      skipped: "own test script",
    });
  });

  it("judges only the changed files whose test the workspace's Vitest config includes", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, {
      [PRICE]: price,
      [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n"),
      [SIGN_IN]: price,
      [SIGN_IN_TEST]: 'import { test } from "@playwright/test";\n\ntest("signs in", async ({ page }) => {\n  await page.goto("/");\n});\n',
    });
    const found = await run(repo.root);
    expect(found.map(({ rule, file }) => ({ rule, file }))).toEqual([{ rule: "branch-coverage", file: PRICE }]);
  }, 120_000);

  it("skips when the workspace's Vitest config includes no test of a changed file", () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [SIGN_IN]: price, [SIGN_IN_TEST]: 'import { test } from "@playwright/test";\n\ntest("signs in", () => {});\n' });
    expect(step(repo.root)).toEqual({ name: "branch-coverage", skipped: "no changed files whose test Vitest includes" });
  });

  it("reports a changed file below 80 % of branches", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    const found = await run(repo.root);
    expect(found.map(({ rule, file }) => ({ rule, file }))).toEqual([{ rule: "branch-coverage", file: PRICE }]);
    expect(found[0]?.message).toContain(BELOW);
    expect(found[0]?.message).toContain("`vitest run --coverage` lists the lines");
  }, 120_000);

  it("measures a changed domain file of a client-server module that has its test beside it", async () => {
    const [order, test] = ["src/server/modules/notebook/domain/order.ts", "src/server/modules/notebook/domain/order.test.ts"];
    const config = 'export default { workspaces: [{ path: ".", shape: "node-client-server", test: "test" }] };\n';
    const repo = templateRepo({ "vitest.config.ts": VITEST, "harness.config.ts": config });
    onFeature(repo, { [order]: price, [test]: priceTest("  expect(price(10, false)).toBe(10);\n").replace("./price", "./order") });
    expect((await run(repo.root)).map(({ rule, file }) => ({ rule, file }))).toEqual([{ rule: "branch-coverage", file: order }]);
  }, 120_000);

  it("passes when every branch runs", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n  expect(price(10, true)).toBe(9);\n") });
    expect(await run(repo.root)).toEqual([]);
  }, 120_000);

  it("passes a changed file without branches", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    const rate = "src/modules/pricing/domain/rate.ts";
    onFeature(repo, {
      [rate]: "export const RATE = 0.2;\n",
      [rate.replace(/\.ts$/, ".test.ts")]:
        'import { expect, it } from "vitest";\nimport { RATE } from "./rate";\n\nit("holds the rate", () => {\n  expect(RATE).toBe(0.2);\n});\n',
    });
    expect(await run(repo.root)).toEqual([]);
  }, 120_000);

  it("reports a file its test never imports at 0 %", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    const unrelated = 'import { expect, it } from "vitest";\n\nit("adds", () => {\n  expect(1 + 1).toBe(2);\n});\n';
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: unrelated });
    const found = await run(repo.root);
    expect(found.map(({ rule, file }) => ({ rule, file }))).toEqual([{ rule: "branch-coverage", file: PRICE }]);
    expect(found[0]?.message).toContain("run 0 % of this file's branches");
  }, 120_000);

  it("reports coverage and one short line when a test of a changed file fails", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(11);\n") });
    const below = await run(repo.root);
    expect(below.map(({ rule, file }) => ({ rule, file }))).toEqual([{ rule: "branch-coverage", file: PRICE }]);
    expect(below[0]?.message).toContain(BELOW);
    repo.write(PRICE_TEST, priceTest("  expect(price(10, false)).toBe(10);\n  expect(price(10, true)).toBe(10);\n"));
    repo.git("commit", "-q", "-am", "a failing test");
    expect(await run(repo.root)).toEqual([{ rule: "branch-coverage-failed", file: "", message: FAILED }]);
  }, 120_000);

  it("keeps the cause of a failure that is not a failing test", async () => {
    const repo = templateRepo({ "vitest.config.ts": 'throw new Error("broken notes config");\n' });
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    const [failed] = await run(repo.root);
    expect(failed?.rule).toBe("branch-coverage-failed");
    expect(failed?.message).toContain("Vitest could not list the workspace's test files");
    expect(failed?.message).toContain("broken notes config");
    expect(failed?.message).not.toContain(FAILED);
  }, 120_000);

  it("fails when Vitest lists the test files only on the second try, and shows the first try's cause", async () => {
    const config = `import fs from "node:fs";\n${VITEST.split("\n")[0]}\n\nif (!fs.existsSync("listed-once")) {\n  fs.writeFileSync("listed-once", "");\n  throw new Error("first notes list");\n}\n\nexport default harnessVitest();\n`;
    const repo = templateRepo({ "vitest.config.ts": config });
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    const [failed, ...rest] = await run(repo.root);
    expect(rest).toEqual([]);
    expect(failed?.rule).toBe("branch-coverage-failed");
    expect(failed?.message).toContain("only on a second try, so no branch coverage was measured");
    expect(failed?.message).toContain("first notes list");
  }, 120_000);

  it("lists the test files in the environment the coverage run gets", async () => {
    const config = `${VITEST.split("\n")[0]}\n\nif (process.env.ACME_NOTES_SHELL !== undefined) throw new Error("a shell variable reached the list");\n\nexport default harnessVitest();\n`;
    const repo = templateRepo({ "vitest.config.ts": config });
    onFeature(repo, { [PRICE]: price, [PRICE_TEST]: priceTest("  expect(price(10, false)).toBe(10);\n") });
    vi.stubEnv("ACME_NOTES_SHELL", "1");
    try {
      const found = await run(repo.root);
      expect(found.map(({ rule, file }) => ({ rule, file }))).toEqual([{ rule: "branch-coverage", file: PRICE }]);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 120_000);

  it("leaves out the report's total entry", () => {
    const repo = templateRepo();
    const output = path.join(repo.root, "coverage-output");
    const measured = coverage.changed(repo.root, [PRICE], output);
    const branches = (pct: number) => ({ branches: { total: 10, covered: pct / 10, skipped: 0, pct } });
    fs.mkdirSync(output, { recursive: true });
    const summary = { total: branches(50), [path.join(fs.realpathSync(repo.root), PRICE)]: branches(100) };
    fs.writeFileSync(path.join(output, "coverage-summary.json"), JSON.stringify(summary));
    expect(measured.findings("", 0)).toEqual([]);
  });

  it("leaves out an unchanged file, a changed file without a test and a fixture, even with a test of its own", () => {
    const test = 'import { it } from "vitest";\n\nit("runs", () => {});\n';
    const old = "src/modules/pricing/domain/old.ts";
    const repo = templateRepo({ [old]: price, [old.replace(/\.ts$/, ".test.ts")]: test });
    onFeature(repo, {
      [PRICE]: price,
      [PRICE_TEST]: test,
      "src/modules/pricing/domain/untested.ts": price,
      "src/modules/pricing/components/total.tsx": "export function Total() { return <p>Acme</p>; }\n",
      "src/modules/pricing/components/total.test.tsx": test,
      "src/shared/lib/utils.ts": "export const cn = (...names: string[]): string => names.join(' ');\n",
      "src/shared/lib/utils.test.ts": test,
      "src/modules/pricing/domain/price.fixture.ts": price,
      "src/modules/pricing/domain/price.fixture.test.ts": test,
    });
    expect(changedTestedSources(repo.root, repo.root)).toEqual([PRICE]);
  });
});
