import fs from "node:fs";
import path from "node:path";
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";
import type { Finding } from "../core/audit/finding.ts";
import { analysisSteps, knipStep, productionKnip } from "../core/gates/ci-steps.ts";
import { runTool } from "../core/gates/run-tool.ts";
import { runInWorkspace } from "../core/gates/fast-gate.ts";
import { importedFromPackage } from "../core/package-usage.ts";
import { resolveHarness } from "../core/path-check.ts";
import { stateDir } from "../core/state/state-file.ts";
import { harnessRuleBlocks } from "../presets/eslint-rules.ts";
import { depcruise } from "../tools/analysis.ts";
import { toolWorkspaces } from "../tools/index.ts";
import { consumerRepo } from "./template-repo.ts";
import { adoptedTurbo } from "./repos/turbo-adopted.ts";
import { TURBO_FILES, turboRepo } from "./repos/turbo-repo.ts";

const BILLING = "packages/billing";
/** Files of src/domain/ that import a fixture of src/server/: a test, a type test and a production file. */
const FIXTURE_IMPORTERS = {
  "src/domain/check.test.ts": 'import { fakeStore } from "../server/store.fixture.ts";\n\nexport const checked = fakeStore;\n',
  "src/domain/check.test-d.ts": 'import type { fakeStore } from "../server/store.fixture.ts";\n\nexport type Checked = typeof fakeStore;\n',
  "src/domain/uses-fixture.ts": 'import { fakeStore } from "../server/store.fixture.ts";\n\nexport const usesFixture = fakeStore;\n',
};
const copied = (name: string): string =>
  `export function ${name}(cents: number, rate: number): number {\n  const gross = cents * rate;\n  const rounded = Math.round(gross);\n  const capped = Math.min(rounded, 1_000_000);\n  const floored = Math.max(capped, 0);\n  const fee = floored > 500 ? 25 : 10;\n  const total = floored + fee;\n  const half = Math.floor(total / 2);\n  const rest = total - half;\n  return half > rest ? half : rest;\n}\n`;

/** depcruise, knip and jscpd of one workspace, as CI with a legacy list and `legacy init` run them, with the real tools. */
async function analyse(repoRoot: string, workspacePath: string): Promise<Finding[]> {
  // The gates work on the real path; jscpd reports real paths, and the temp folder is a symlink on macOS.
  const root = fs.realpathSync(repoRoot);
  const harness = resolveHarness(root);
  const group = toolWorkspaces(root, harness.workspaces).find(({ workspace }) => workspace.path === workspacePath);
  if (group === undefined) throw new Error(`${workspacePath} runs no tools`);
  const output = fs.mkdtempSync(path.join(stateDir(root), "jscpd-"));
  const findings: Finding[] = [];
  for (const step of analysisSteps(root, harness, group, true, output)) {
    if (!("skipped" in step)) findings.push(...(await runInWorkspace(root, workspacePath, step)));
  }
  return findings;
}

describe("dependency-cruiser, knip and jscpd in a package (create-turbo in miniature)", () => {
  it("find nothing in the package as adopted, then a cycle, an impure domain file, an unused public export and copied code", async () => {
    const repo = adoptedTurbo();
    expect(repo.report).toContain("created packages/billing/knip.config.ts: harness preset");
    expect(repo.read(`${BILLING}/knip.config.ts`)).toContain("export default harnessKnipPackage();");
    expect(repo.read(`${BILLING}/.dependency-cruiser.json`)).toContain("presets/dependency-cruiser-package.json");
    expect((JSON.parse(repo.read(`${BILLING}/package.json`)) as { scripts: Record<string, string> }).scripts).toMatchObject({
      depcruise: "depcruise src --config .dependency-cruiser.json",
      knip: "knip",
      jscpd: "jscpd src --config ../../tooling/harness/presets/jscpd.json --output node_modules/.cache/jscpd",
    });
    expect(fs.existsSync(path.join(repo.root, "packages/eslint-config/knip.config.ts"))).toBe(false);
    expect(await analyse(repo.root, BILLING)).toEqual([]);

    const write = (file: string, text: string): void => repo.write(`${BILLING}/src/${file}`, text);
    write("lib/first.ts", 'import { second } from "./second.ts";\n\nexport const first = (): number => second() + 1;\n');
    write("lib/second.ts", 'import { first } from "./first.ts";\n\nexport const second = (): number => (Math.random() > 2 ? first() : 0);\n');
    write("domain/stored.ts", 'import { readFileSync } from "node:fs";\n\nexport const stored = (file: string): string => readFileSync(file, "utf8");\n');
    write("components/price-tag.ts", 'import { rows } from "../server/rows.ts";\n\nexport const priceTag = (): number => rows().length;\n');
    write("server/rows.ts", 'import "server-only";\n\nexport const rows = (): number[] => [];\n');
    write("lib/copy-one.ts", copied("priceOne"));
    write("lib/copy-two.ts", copied("priceTwo"));
    const index = `export type Price = { cents: number };\nexport { first } from "./lib/first.ts";\nexport { stored } from "./domain/stored.ts";\nexport { priceTag } from "./components/price-tag.ts";\nexport { priceOne } from "./lib/copy-one.ts";\nexport { priceTwo } from "./lib/copy-two.ts";\n`;
    write("index.ts", index);
    repo.write("apps/web/modules/pricing/index.ts", 'export { first, priceOne, priceTwo, stored } from "@repo/billing";\n');

    const findings = await analyse(repo.root, BILLING);
    const found = findings.map(({ rule, file }) => `${rule} ${file.slice(BILLING.length + 1)}`);
    expect(found).toEqual(
      expect.arrayContaining(["domain-pure-core src/domain/stored.ts", "server-public-api src/components/price-tag.ts", "index-client-safe src/index.ts"]),
    );
    expect(found.filter((entry) => entry.startsWith("no-circular")).length).toBeGreaterThan(0);
    expect(found.filter((entry) => entry.startsWith("jscpd")).sort()).toEqual(["jscpd src/lib/copy-one.ts", "jscpd src/lib/copy-two.ts"]);
    // Price, first, stored and the two copies are imported by apps/web; priceTag is public and nobody imports it.
    const unused = findings
      .filter(({ rule }) => rule.startsWith("knip-"))
      .map(({ file, message }) => `${file.slice(BILLING.length + 1)} ${message.split(". ")[0] ?? ""}`);
    expect(unused.sort()).toEqual(["src/components/price-tag.ts unused export priceTag", "src/index.ts unused export priceTag"]);
  }, 600_000);

  it("counts a Playwright spec of an e2e workspace as a caller of a package in the ordinary knip step only", async () => {
    const repo = adoptedTurbo({
      "harness.config.ts":
        TURBO_FILES["harness.config.ts"]
          ?.replace('{ path: "packages/*", shape: "package" },', '{ path: "packages/*", shape: "package" },\n    { path: "e2e", shape: "e2e" },')
          .replace('"turbo.json"]', '"turbo.json", "e2e"]') ?? "",
    });
    repo.write(`${BILLING}/src/index.ts`, "export type Price = { cents: number };\nexport const fromSpec = 1;\nexport const nobody = 2;\n");
    repo.write(
      "e2e/tests/login.spec.ts",
      'import { expect, test } from "@playwright/test";\nimport { fromSpec } from "@repo/billing";\n\ntest("shows the price", () => {\n  expect(fromSpec).toBe(1);\n});\n',
    );
    const root = fs.realpathSync(repo.root);
    const harness = resolveHarness(root);
    const group = toolWorkspaces(root, harness.workspaces).find(({ workspace }) => workspace.path === BILLING);
    if (group === undefined) throw new Error(`${BILLING} runs no tools`);
    const unused = (findings: Finding[]) => findings.filter(({ file }) => file === `${BILLING}/src/index.ts`).map(({ message }) => message.split(". ")[0]);
    const production = await Promise.all(productionKnip(root, harness, group).map((step) => runInWorkspace(root, BILLING, step)));
    expect(unused(production.flat()).sort()).toEqual(["unused export fromSpec", "unused export nobody"]);
    expect(unused(await runInWorkspace(root, BILLING, knipStep(root, group, true)))).toEqual(["unused export nobody"]);
  }, 600_000);

  it("lets a test reach a fixture in src/server/, and keeps the other server files and production code from it", async () => {
    const repo = consumerRepo({
      "package.json": '{ "name": "@acme/billing", "type": "module" }\n',
      "tsconfig.json":
        '{ "compilerOptions": { "strict": true, "module": "nodenext", "noEmit": true, "allowImportingTsExtensions": true }, "include": ["src"] }\n',
      ".dependency-cruiser.json": '{\n  "extends": "./tooling/harness/presets/dependency-cruiser-package.json"\n}\n',
      "src/server/store.ts": "export type Store = { id: string };\n",
      "src/server/store.fixture.ts": 'import type { Store } from "./store.ts";\n\nexport const fakeStore: Store = { id: "a" };\n',
      ...FIXTURE_IMPORTERS,
      "src/domain/private.test.ts": 'import type { Store } from "../server/store.ts";\n\nexport type Private = Store;\n',
    });
    const workspace = { path: "", shape: "package", tools: "eslint-prettier", next: false } as const;
    const findings = await runTool(
      repo.root,
      depcruise.report(repo.root, workspace, new Set(), () => undefined),
    );
    expect(findings.map(({ rule, file }) => `${rule} ${file}`).sort()).toEqual([
      "domain-pure-path src/domain/uses-fixture.ts",
      "not-to-test src/domain/uses-fixture.ts",
      "server-public-api src/domain/private.test.ts",
    ]);
  }, 120_000);

  it("lints a test, a type test and a production file of src/domain/ that import a fixture in src/server/ with the package preset", () => {
    const blocks = harnessRuleBlocks("package").flatMap((block) => {
      const setting = block.rules["no-restricted-imports"];
      return setting === undefined ? [] : [{ ...block, rules: { "no-restricted-imports": setting } }];
    });
    const linter = new Linter({ cwd: process.cwd() });
    const config: Linter.Config[] = [{ files: ["**/*.ts"], languageOptions: { parser: tseslint.parser } }, ...blocks];
    const rules = Object.entries(FIXTURE_IMPORTERS).map(([file, text]) =>
      [file, ...linter.verify(text, config, path.join(process.cwd(), file)).map(({ ruleId, line }) => `${ruleId ?? "parse"}:${line}`)].join(" "),
    );
    expect(rules).toEqual(["src/domain/check.test.ts", "src/domain/check.test-d.ts", "src/domain/uses-fixture.ts no-restricted-imports:1"]);
  });

  it("leaves out an importer by the workspace that owns it: an e2e workspace at the root, and a service nested in an e2e folder", () => {
    const configured = (entries: string): string =>
      TURBO_FILES["harness.config.ts"]?.replace('{ path: "packages/*", shape: "package" },', `{ path: "packages/*", shape: "package" },\n    ${entries}`) ?? "";
    const importing = (name: string): string => `import { ${name} } from "@repo/billing";\n\nexport const used = ${name};\n`;
    const used = (root: string, production: boolean): string[] => {
      const names = importedFromPackage(root, BILLING, production ? resolveHarness(root) : undefined).get("src/index.ts");
      return [...(names ?? [])].sort();
    };
    const atRoot = turboRepo({
      "harness.config.ts": configured('{ path: ".", shape: "e2e" },'),
      "tests/login.spec.ts": importing("fromSpec"),
      "apps/web/modules/pricing/index.ts": importing("fromApp"),
    });
    expect(used(atRoot.root, true)).toEqual(["Price", "fromApp"]);
    expect(used(atRoot.root, false)).toEqual(["Price", "fromApp", "fromSpec"]);
    const nested = turboRepo({
      "harness.config.ts": configured('{ path: "e2e", shape: "e2e" },\n    { path: "e2e/service", shape: "node-service" },'),
      "e2e/tests/login.spec.ts": importing("fromSpec"),
      "e2e/service/src/main.ts": importing("fromService"),
    });
    expect(used(nested.root, true)).toEqual(["Price", "fromService"]);
    expect(used(nested.root, false)).toEqual(["Price", "fromService", "fromSpec"]);
  });

  it("counts another workspace's test as the caller of an entry that is a fixture, by the names it takes", () => {
    const manifest = { name: "@repo/billing", exports: { ".": "./src/index.ts", "./testing": "./src/domain/price.fixture.ts" } };
    const repo = turboRepo({
      "packages/billing/package.json": `${JSON.stringify(manifest)}\n`,
      "packages/billing/src/domain/price.fixture.ts": "export const fakePrice = { cents: 1 };\nexport const unused = 2;\n",
      "apps/web/modules/pricing/price.test.ts":
        'import type { Price } from "@repo/billing";\nimport { fakePrice } from "@repo/billing/testing";\nexport const p: Price = fakePrice;\n',
      "apps/web/modules/pricing/all.test.ts": 'import * as testing from "@repo/billing/testing";\nexport const all = testing;\n',
    });
    const used = importedFromPackage(repo.root, BILLING, resolveHarness(repo.root));
    expect([...(used.get("src/domain/price.fixture.ts") ?? [])]).toEqual(["fakePrice"]);
    expect([...(used.get("src/index.ts") ?? [])]).toEqual(["Price"]);
  });

  it("reads what other workspaces import from a package's entries, by name, through its exports", () => {
    const repo = turboRepo({
      "apps/docs/modules/a/index.ts": 'import * as billing from "@repo/billing/server";\nexport const a = billing;\n',
      "apps/docs/modules/b/index.ts": 'export { Button as B } from "@repo/ui/button";\nconst card = import("@repo/ui/card");\nexport const b = card;\n',
      "packages/billing/src/lib/self.ts": 'import type { Price } from "@repo/billing";\nexport type Self = Price;\n',
    });
    const used = (workspace: string) => Object.fromEntries([...importedFromPackage(repo.root, workspace)].map(([file, names]) => [file, [...names].sort()]));
    expect(used(BILLING)).toEqual({ "src/index.ts": ["Price"], "src/server.ts": ["*", "getPrices"] });
    expect(used("packages/ui")).toEqual({ "src/button.tsx": ["Button"], "src/card.tsx": ["*"] });
    expect(used("packages/typescript-config")).toEqual({});
  });
});
