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
  const placed = placeStep(repo.root, "apps/web", mutation);
  if ("finding" in placed) throw new Error(placed.finding.message);
  expect(await runTool(repo.root, placed)).toEqual([]);
  const report = statuses.parse(JSON.parse(fs.readFileSync(path.join(path.dirname(mutation.command[2] ?? ""), "mutation.json"), "utf8")));
  expect(report.files[PRICE]?.mutants.map(({ status }) => status)).toContain("Killed");
  await mutationStep(repo.root, group, () => undefined);
  expect(["apps/api/package.json", "tooling/harness/presets/vitest.ts"].filter((file) => !fs.existsSync(path.join(repo.root, file)))).toEqual([]);
}, 180_000);
