import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { runTool } from "../../core/gates/run-tool.ts";
import { resolveHarness } from "../../core/path-check.ts";
import { templateRepo } from "../../testing/template-repo.ts";
import { toolWorkspaces } from "../index.ts";
import { placeStep } from "../tool-set.ts";
import { isAbove, KILLING_CASES, onFeature, PRICE, PRICE_TEST, priceTest } from "./stryker.fixture.ts";
import { mutationStep } from "./stryker.ts";

const statuses = z.object({ files: z.record(z.string(), z.object({ mutants: z.array(z.object({ status: z.string() })) })) });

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
  if ("finding" in mutation) throw new Error(mutation.finding.message);
  const placed = placeStep(repo.root, "apps/web", mutation);
  if ("finding" in placed) throw new Error(placed.finding.message);
  expect(await runTool(repo.root, placed)).toEqual([]);
  const report = statuses.parse(JSON.parse(fs.readFileSync(path.join(path.dirname(mutation.command[2] ?? ""), "mutation.json"), "utf8")));
  expect(report.files[PRICE]?.mutants.map(({ status }) => status)).toContain("Killed");
  await mutationStep(repo.root, group, () => undefined);
  expect(["apps/api/package.json", "tooling/harness/presets/vitest.ts"].filter((file) => !fs.existsSync(path.join(repo.root, file)))).toEqual([]);
}, 180_000);

it("reuses a real result only while the workspace and test helpers stay unchanged", async () => {
  const repo = templateRepo({
    "vitest.config.ts": 'import { harnessVitest } from "./tooling/harness/presets/vitest.ts";\nexport default harnessVitest();\n',
  });
  const helper = "src/modules/pricing/domain/cases.fixture.ts";
  onFeature(repo, {
    [PRICE]: isAbove,
    [PRICE_TEST]:
      'import { cases } from "./cases.fixture";\n' + priceTest("  for (const [value, expected] of cases) expect(isAbove(value, 5)).toBe(expected);\n"),
    [helper]: "export const cases = [[1, false], [5, false], [10, true]] as const;\n",
  });
  const group = toolWorkspaces(repo.root, resolveHarness(repo.root).workspaces)[0];
  if (!group) throw new Error("missing workspace");
  const prepare = async () => {
    const [step] = await mutationStep(repo.root, group, () => undefined);
    if (!step || "skipped" in step) throw new Error(step?.skipped);
    if ("finding" in step) throw new Error(step.finding.message);
    return step;
  };
  const first = await prepare();
  const config = z.object({ incremental: z.literal(true), incrementalFile: z.string() }).parse(JSON.parse(fs.readFileSync(first.command[2] ?? "", "utf8")));
  expect(await runTool(repo.root, first)).toEqual([]);
  // A graceful interrupt stores just the completed mutations. Leave one to resume.
  const saved = z.looseObject({ files: z.record(z.string(), z.looseObject({ mutants: z.array(z.unknown()) })) });
  const report = saved.parse(JSON.parse(fs.readFileSync(config.incrementalFile, "utf8")));
  const mutants = report.files[PRICE]?.mutants;
  if (!mutants || mutants.length < 2) throw new Error("expected at least two mutants");
  const total = mutants.length;
  mutants.pop();
  fs.writeFileSync(config.incrementalFile, JSON.stringify(report));
  const second = await prepare();
  let log = "";
  expect(
    await runTool(repo.root, {
      ...second,
      findings: (output, code) => {
        log = output;
        return second.findings(output, code);
      },
    }),
  ).toEqual([]);
  expect(log).toContain(`${total - 1} of ${total} mutant result(s) are reused`);
  expect(saved.parse(JSON.parse(fs.readFileSync(config.incrementalFile, "utf8"))).files[PRICE]?.mutants).toHaveLength(total);
  repo.write(helper, "export const cases = [[1, false]] as const;\n");
  const findings = await runTool(repo.root, await prepare());
  expect(findings.some((finding) => finding.message.includes("survived"))).toBe(true);
  repo.write(PRICE, isAbove.replace(">", ">="));
  await prepare();
  expect(fs.existsSync(config.incrementalFile)).toBe(false);
  fs.writeFileSync(config.incrementalFile, "{");
  await prepare();
  expect(fs.existsSync(config.incrementalFile)).toBe(false);
}, 180_000);
