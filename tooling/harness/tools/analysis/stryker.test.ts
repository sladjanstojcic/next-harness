import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runTool, type SkippedStep, type ToolStep } from "../../core/gates/run-tool.ts";
import { resolveHarness } from "../../core/path-check.ts";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { templateRepo } from "../../testing/template-repo.ts";
import { toolWorkspaces } from "../index.ts";
import { mutationStep } from "./stryker.ts";

const PRICE = "src/modules/pricing/domain/price.ts";
const PRICE_TEST = "src/modules/pricing/domain/price.test.ts";
const VITEST = 'import { harnessVitest } from "./tooling/harness/presets/vitest.ts";\n\nexport default harnessVitest();\n';
const isAbove = "export const isAbove = (price: number, limit: number): boolean => price > limit;\n";
const priceTest = (cases: string): string =>
  `import { expect, it } from "vitest";\nimport { isAbove } from "./price";\n\nit("compares a price with the limit", () => {\n${cases}});\n`;

const step = (root: string, notes: string[] = []): ToolStep | SkippedStep => {
  const [group] = toolWorkspaces(root, resolveHarness(root).workspaces);
  if (group === undefined) throw new Error("the fixture has no workspace");
  return mutationStep(root, group, (line) => notes.push(line));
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
  it("skips without changed domain files", () => {
    const repo = templateRepo();
    onFeature(repo, { "src/app/about/page.tsx": "export default function About() { return <main>Acme</main>; }\n" });
    expect(step(repo.root)).toEqual({ name: "stryker", skipped: "no changed domain files" });
  });

  it("skips a workspace without stryker", () => {
    const repo = makeRepo({ "package.json": '{ "name": "notes" }\n' });
    onFeature(repo, { [PRICE]: isAbove });
    expect(step(repo.root)).toEqual({ name: "stryker", skipped: "stryker not installed" });
  });

  it("skips in a shallow checkout", () => {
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
      expect(step(clone)).toEqual({ name: "stryker", skipped: "no merge base" });
    } finally {
      fs.rmSync(path.dirname(clone), { recursive: true, force: true });
    }
  });

  it("reports survived mutants below the threshold", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    onFeature(repo, { [PRICE]: isAbove, [PRICE_TEST]: priceTest("  expect(isAbove(10, 5)).toBe(true);\n") });
    const mutation = step(repo.root);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    const found = await runTool(repo.root, mutation);
    expect(found.map(({ rule, file, line }) => ({ rule, file, line }))).toContainEqual({ rule: "stryker", file: PRICE, line: 1 });
    expect(found.map(({ message }) => message).join("\n")).toContain("EqualityOperator");
    expect(found.map(({ file }) => file)).not.toContain(PRICE_TEST);
  }, 180_000);

  it("passes when every mutant is killed", async () => {
    const repo = templateRepo({ "vitest.config.ts": VITEST });
    const cases = "  expect(isAbove(10, 5)).toBe(true);\n  expect(isAbove(1, 5)).toBe(false);\n  expect(isAbove(5, 5)).toBe(false);\n";
    onFeature(repo, { [PRICE]: isAbove, [PRICE_TEST]: priceTest(cases) });
    const notes: string[] = [];
    const mutation = step(repo.root, notes);
    if ("skipped" in mutation) throw new Error(mutation.skipped);
    expect(await runTool(repo.root, mutation)).toEqual([]);
    expect(notes).toEqual([]);
  }, 180_000);

  it("passes at the threshold and names the survivors in a note", () => {
    const repo = templateRepo();
    onFeature(repo, { [PRICE]: isAbove });
    const notes: string[] = [];
    const mutation = step(repo.root, notes);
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
});
