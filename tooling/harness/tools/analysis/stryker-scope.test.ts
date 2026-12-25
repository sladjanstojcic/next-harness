import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runTool, type ToolStep } from "../../core/gates/run-tool.ts";
import { resolveHarness } from "../../core/path-check.ts";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { templateRepo } from "../../testing/template-repo.ts";
import { toolWorkspaces } from "../index.ts";
import { countingInstrumenter, isAbove, onFeature, PRICE, sandboxFiles, withInstrumenter } from "./stryker.fixture.ts";
import { mutationStep } from "./stryker.ts";

/** A repository whose installed instrumenter finds `count` mutants in the changed domain file. */
async function changeOf(count: number): Promise<{ mutation: ToolStep; notes: string[]; again: () => Promise<unknown> }> {
  const repo = makeRepo(withInstrumenter(countingInstrumenter(count)));
  onFeature(repo, { [PRICE]: isAbove });
  return mutationOf(repo);
}

async function mutationOf(repo: RepoFixture): Promise<{ mutation: ToolStep; notes: string[]; again: () => Promise<unknown> }> {
  const [group] = toolWorkspaces(repo.root, resolveHarness(repo.root).workspaces);
  if (group === undefined) throw new Error("the fixture has no workspace");
  const notes: string[] = [];
  const again = () => mutationStep(repo.root, group, (line) => notes.push(line));
  const [mutation] = await mutationStep(repo.root, group, (line) => notes.push(line));
  if (mutation === undefined || !("command" in mutation)) throw new Error("the fixture has no mutation run");
  return { mutation, notes, again };
}

const configFile = (mutation: ToolStep): string => mutation.command[2] ?? "";
const config = (mutation: ToolStep): unknown => JSON.parse(fs.readFileSync(configFile(mutation), "utf8"));

describe("a mutation run's scope and sandbox", () => {
  it("tests every mutant, static ones too, up to 1000", async () => {
    const { mutation, notes } = await changeOf(1000);
    expect(config(mutation)).toMatchObject({ mutate: [PRICE], ignoreStatic: false });
    expect(notes).toEqual([]);
  });

  it("removes the sandbox a stopped run left", async () => {
    const { mutation, again } = await changeOf(1);
    const left = path.join(path.dirname(configFile(mutation)), "tmp", "sandbox-old", "e2e", "home.test.ts");
    fs.mkdirSync(path.dirname(left), { recursive: true });
    fs.writeFileSync(left, "");
    await again();
    expect(fs.existsSync(left)).toBe(false);
  });

  it("keeps private files and packaged apps out of a real sandbox without dropping source or example files", async () => {
    const repo = templateRepo({
      "vitest.config.ts": 'import { harnessVitest } from "./tooling/harness/presets/vitest.ts";\n\nexport default harnessVitest();\n',
    });
    sandboxFiles(repo);
    const { mutation } = await mutationOf(repo);
    expect(config(mutation)).toMatchObject({
      mutate: [PRICE],
      dryRunTimeoutMinutes: 10,
      thresholds: { break: 80 },
    });
    expect(await runTool(repo.root, mutation)).toEqual([]);
  }, 180_000);
});
