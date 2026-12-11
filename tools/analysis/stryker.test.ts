import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Finding } from "../../core/audit/finding.ts";
import { runTool, type SkippedStep, type ToolStep } from "../../core/gates/run-tool.ts";
import { resolveHarness } from "../../core/path-check.ts";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { templateRepo } from "../../testing/template-repo.ts";
import { toolWorkspaces, type WorkspaceTools } from "../index.ts";
import { placeStep } from "../tool-set.ts";
import { mutationStep } from "./stryker.ts";

const PRICE = "src/modules/pricing/domain/price.ts";
const PRICE_TEST = "src/modules/pricing/domain/price.test.ts";
const VITEST = 'import { harnessVitest } from "./tooling/harness/presets/vitest.ts";\n\nexport default harnessVitest();\n';
const KILLING_CASES = "  expect(isAbove(10, 5)).toBe(true);\n  expect(isAbove(1, 5)).toBe(false);\n  expect(isAbove(5, 5)).toBe(false);\n";
const isAbove = "export const isAbove = (price: number, limit: number): boolean => price > limit;\n";
const MONEY = {
  "src/modules/pricing/domain/money.ts": "export type Money = { amount: number };\n",
  "src/modules/pricing/domain/money.test.ts":
    'import { expect, it } from "vitest";\nimport type { Money } from "./money";\n\nit("holds an amount", () => {\n  const money: Money = { amount: 5 };\n  expect(money.amount).toBe(5);\n});\n',
};
const priceTest = (cases: string): string =>
  `import { expect, it } from "vitest";\nimport { isAbove } from "./price";\n\nit("compares a price with the limit", () => {\n${cases}});\n`;

const step = async (root: string, notes: string[] = [], change = (group: WorkspaceTools) => group): Promise<ToolStep | SkippedStep> => {
  const [group] = toolWorkspaces(root, resolveHarness(root).workspaces);
  if (group === undefined) throw new Error("the fixture has no workspace");
  const [first] = await mutationStep(root, change(group), (line) => notes.push(line));
  if (first === undefined) throw new Error("the shape has no mutation step");
  return first;
};

const run = async (root: string): Promise<Finding[]> => {
  const mutation = await step(root);
  if ("skipped" in mutation) throw new Error(mutation.skipped);
  return runTool(root, mutation);
};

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

describe("mutation testing of changed domain files", () => {
  it("skips without changed domain files", async () => {
    const repo = templateRepo();
    onFeature(repo, { "src/app/about/page.tsx": "export default function About() { return <main>Acme</main>; }\n" });
    expect(await step(repo.root)).toEqual({ name: "stryker", skipped: "no changed domain files" });
  });

  it("skips a changed fixture in domain/, which is test code", async () => {
    const repo = templateRepo();
    onFeature(repo, { "src/modules/pricing/domain/price.fixture.ts": "export const limit = 10;\n" });
    expect(await step(repo.root)).toEqual({ name: "stryker", skipped: "no changed domain files" });
  });

  it("skips a workspace without stryker", async () => {
    const repo = makeRepo({ "package.json": '{ "name": "notes" }\n' });
    onFeature(repo, { [PRICE]: isAbove });
    expect(await step(repo.root)).toEqual({ name: "stryker", skipped: "stryker not installed" });
  });

  it("gives Stryker every changed domain file when its instrumenter cannot load", async () => {
    const instrumenter = "node_modules/@stryker-mutator/instrumenter";
    const repo = makeRepo({
      "package.json": '{ "name": "notes" }\n',
      "node_modules/.bin/stryker": "",
      [`${instrumenter}/package.json`]: '{ "name": "@stryker-mutator/instrumenter", "main": "index.js" }\n',
      [`${instrumenter}/index.js`]: 'throw new Error("broken install");\n',
    });
    onFeature(repo, { [PRICE]: isAbove });
    const mutation = await step(repo.root);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    expect(JSON.parse(fs.readFileSync(mutation.command[2] ?? "", "utf8"))).toMatchObject({ mutate: [PRICE] });
  });

  it("skips a workspace with its own test script", async () => {
    const repo = templateRepo();
    onFeature(repo, { [PRICE]: isAbove });
    expect(await step(repo.root, [], (group) => ({ ...group, workspace: { ...group.workspace, test: "test" } }))).toEqual({
      name: "stryker",
      skipped: "own test script",
    });
  });

  it("mutates a changed domain file of a client-server module, even where an older config still names its test script", async () => {
    const order = "src/server/modules/notebook/domain/order.ts";
    const repo = templateRepo({ "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "node-client-server", test: "test" }] };\n' });
    onFeature(repo, { [order]: isAbove });
    const mutation = await step(repo.root);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    expect(JSON.parse(fs.readFileSync(mutation.command[2] ?? "", "utf8"))).toMatchObject({ mutate: [order] });
  });

  it("mutates a changed domain file of a nested PocketBase module, whose workspace names no test script", async () => {
    const config =
      'export default { workspaces: [{ path: ".", shape: "next-modules", next: true }, { path: "pocketbase", shape: "pocketbase" }], root: { entries: ["pocketbase"] } };\n';
    const repo = templateRepo({ "harness.config.ts": config });
    onFeature(repo, { "pocketbase/pb_hooks/modules/notes/domain/limit.ts": isAbove });
    const group = toolWorkspaces(repo.root, resolveHarness(repo.root).workspaces).find(({ workspace }) => workspace.shape === "pocketbase");
    if (group === undefined) throw new Error("the fixture has no pocketbase workspace");
    const [mutation] = await mutationStep(repo.root, group, () => undefined);
    if (mutation === undefined || "skipped" in mutation) throw new Error(mutation?.skipped ?? "no mutation step");
    expect(JSON.parse(fs.readFileSync(mutation.command[2] ?? "", "utf8"))).toMatchObject({ mutate: ["pb_hooks/modules/notes/domain/limit.ts"] });
  });

  it("skips in a shallow checkout", async () => {
    const repo = templateRepo();
    repo.git("checkout", "-q", "-b", "feature");
    repo.write(PRICE, isAbove);
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "feature");
    repo.git("checkout", "-q", "main");
    const clone = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "next harness-shallow-")), "clone");
    try {
      repo.git("clone", "-q", "--depth", "1", "--branch", "feature", `file://${fs.realpathSync(repo.root)}`, clone);
      fs.symlinkSync(fs.realpathSync(path.join(repo.root, "node_modules")), path.join(clone, "node_modules"), "dir");
      expect(await step(clone)).toEqual({ name: "stryker", skipped: "no merge base" });
    } finally {
      fs.rmSync(path.dirname(clone), { recursive: true, force: true });
    }
  });

  it("reports survived mutants below the threshold", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: isAbove, [PRICE_TEST]: priceTest("  expect(isAbove(10, 5)).toBe(true);\n") });
    const mutation = await step(repo.root);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    const found = await runTool(repo.root, mutation);
    expect(found.map(({ rule, file, line }) => ({ rule, file, line }))).toContainEqual({ rule: "stryker", file: PRICE, line: 1 });
    expect(found.map(({ message }) => message).join("\n")).toContain("EqualityOperator");
    expect(found.map(({ file }) => file)).not.toContain(PRICE_TEST);
  }, 180_000);

  it("reports a changed domain file that no test runs", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: isAbove });
    const found = await run(repo.root);
    expect(found.map(({ rule, file }) => ({ rule, file }))).toContainEqual({ rule: "stryker", file: PRICE });
    expect(found.map(({ message }) => message).join("\n")).toContain("runs in no test");
  }, 180_000);

  it("skips a change whose domain files hold only types", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, MONEY);
    expect(await step(repo.root)).toEqual({ name: "stryker", skipped: "no mutants in changed domain files" });
  });

  it("flags only the untested file beside a types-only file", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { ...MONEY, [PRICE]: isAbove });
    expect([...new Set((await run(repo.root)).map(({ rule, file }) => `${rule} ${file}`))]).toEqual([`stryker ${PRICE}`]);
  }, 180_000);

  it("names failing unit tests in one plain line", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: isAbove, [PRICE_TEST]: priceTest("  expect(isAbove(1, 5)).toBe(true);\n") });
    const mutation = await step(repo.root);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    expect(JSON.parse(fs.readFileSync(mutation.command[2] ?? "", "utf8"))).toMatchObject({ allowConsoleColors: false });
    const found = await runTool(repo.root, mutation);
    expect(found).toHaveLength(1);
    expect(found[0]?.rule).toBe("stryker-failed");
    expect(found[0]?.message).toContain("unit tests fail");
    expect(found[0]?.message).not.toMatch(/\n/);
    expect(found[0]?.message).not.toContain("\u001b");
  }, 180_000);

  it("passes when every mutant is killed", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: isAbove, [PRICE_TEST]: priceTest(KILLING_CASES) });
    const notes: string[] = [];
    const mutation = await step(repo.root, notes);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    expect(await runTool(repo.root, mutation)).toEqual([]);
    expect(notes).toEqual([]);
  }, 180_000);

  it("runs in a nested workspace whose Vitest and TypeScript configs reach outside it", async () => {
    const nested = 'import { harnessVitest } from "../../tooling/harness/presets/vitest.ts";\n\nexport default harnessVitest();\n';
    const repo = templateRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: "apps/web", shape: "next-modules" }, { path: "apps/api", shape: "next-modules" }] };\n',
      ...Object.fromEntries(
        ["web", "api"].flatMap((app) => [
          [`apps/${app}/package.json`, `{ "name": "${app}" }\n`],
          [`apps/${app}/vitest.config.ts`, nested],
          [`apps/${app}/tsconfig.json`, '{ "extends": "../../tsconfig.json" }\n'],
        ]),
      ),
    });
    onFeature(repo, { [`apps/web/${PRICE}`]: isAbove, [`apps/web/${PRICE_TEST}`]: priceTest(KILLING_CASES) });
    const group = toolWorkspaces(repo.root, resolveHarness(repo.root).workspaces).find(({ workspace }) => workspace.path === "apps/web");
    if (group === undefined) throw new Error("the fixture has no apps/web workspace");
    const [mutation] = await mutationStep(repo.root, group, () => undefined);
    if (mutation === undefined || "skipped" in mutation) throw new Error(mutation?.skipped ?? "no mutation step");
    const placed = placeStep(repo.root, "apps/web", mutation);
    if ("finding" in placed) throw new Error(placed.finding.message);
    expect(await runTool(repo.root, placed)).toEqual([]);
    const report: unknown = JSON.parse(fs.readFileSync(path.join(path.dirname(mutation.command[2] ?? ""), "mutation.json"), "utf8"));
    expect(report).toMatchObject({ files: { [PRICE]: { mutants: expect.arrayContaining([expect.objectContaining({ status: "Killed" })]) } } });
    await mutationStep(repo.root, group, () => undefined);
    expect(["apps/api/package.json", "tooling/harness/presets/vitest.ts"].filter((file) => !fs.existsSync(path.join(repo.root, file)))).toEqual([]);
  }, 180_000);

  it("passes at the threshold and names the survivors in a note", async () => {
    const repo = templateRepo();
    onFeature(repo, { [PRICE]: isAbove });
    const notes: string[] = [];
    const mutation = await step(repo.root, notes);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    const mutant = (status: string) => ({
      mutatorName: "EqualityOperator",
      replacement: "price >= limit",
      status,
      location: { start: { line: 1, column: 66 } },
    });
    const report = { files: { [PRICE]: { mutants: [mutant("Survived"), ...["Killed", "Killed", "Killed", "Killed"].map(mutant)] } } };
    fs.writeFileSync(path.join(path.dirname(mutation.command[2] ?? ""), "mutation.json"), JSON.stringify(report));
    expect(mutation.findings("", 0)).toEqual([]);
    expect(notes).toEqual([
      `stryker: 1 surviving mutant, at or above 80 % killed:\n${PRICE}:1 stryker — EqualityOperator mutant \`price >= limit\` survived: no test fails when this line changes. Add a test that checks the case.`,
    ]);
  });

  it("names git-root paths in a nested workspace's note", async () => {
    const repo = templateRepo();
    onFeature(repo, { [`apps/web/${PRICE}`]: isAbove });
    const notes: string[] = [];
    const nested = (group: WorkspaceTools): WorkspaceTools => ({
      ...group,
      dir: path.join(repo.root, "apps/web"),
      workspace: { ...group.workspace, path: "apps/web" },
    });
    const mutation = await step(repo.root, notes, nested);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    const mutant = { mutatorName: "EqualityOperator", status: "Survived", location: { start: { line: 1 } } };
    const report = { files: { [PRICE]: { mutants: [mutant, ...[1, 2, 3, 4].map(() => ({ ...mutant, status: "Killed" }))] } } };
    fs.writeFileSync(path.join(path.dirname(mutation.command[2] ?? ""), "mutation.json"), JSON.stringify(report));
    expect(mutation.findings("", 0)).toEqual([]);
    expect(notes.join("\n")).toContain(`\napps/web/${PRICE}:1 stryker`);
  });
});
