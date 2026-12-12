import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ciGate } from "../core/gates/ci-gate.ts";
import { doneGate } from "../core/gates/done-gate.ts";
import { fastGate } from "../core/gates/fast-gate.ts";
import * as runner from "../core/gates/run-tool.ts";
import { MAX_COMPLEXITY, MAX_DEPTH, MAX_FILE_LINES, MAX_FUNCTION_LINES, MAX_PARAMS, SPLIT_ADVICE } from "../shapes/limits.ts";
import { VITEST_PLUGIN, WEAK_MATCHERS } from "../presets/eslint-rules.ts";
import { expectedRules } from "../tools/eslint/eslint-preset.ts";
import { oxc, OXLINT_OWNED } from "../tools/oxc.ts";
import { MAKERKIT_KIT_ROUTE, MAKERKIT_ROUTE, makerkitConfig, makerkitRepo } from "./repos/makerkit-repo.ts";

afterEach(() => vi.restoreAllMocks());

const PLAN_RULES = [
  "typescript/no-explicit-any",
  "typescript/ban-ts-comment",
  "typescript/no-non-null-assertion",
  "no-console",
  "no-eval",
  "max-lines",
  "max-depth",
  "max-params",
  "complexity",
  "preserve-caught-error",
  "no-nested-ternary",
];
const TEST_FILES = ["**/*.test.ts", "**/*.test.tsx", "**/*.fixture.ts", "**/*.fixture.tsx", "**/*.spec.ts", "**/*.setup.ts"];
/** The test files the harness's Vitest preset runs and their fixtures; oxlint ignores a `!e2e/**` pattern in an override's files. */
const VITEST_FILES = [
  "**/src/**/*.{test,fixture}.ts",
  "**/src/**/*.{test,fixture}.tsx",
  "**/{app,modules,shared}/**/*.{test,fixture}.ts",
  "**/{app,modules,shared}/**/*.{test,fixture}.tsx",
  "**/scripts/**/*.{test,fixture}.ts",
];

const oxlintConfig = z.object({
  plugins: z.array(z.string()),
  rules: z.record(z.string(), z.unknown()),
  overrides: z.array(z.object({ files: z.array(z.string()), rules: z.record(z.string(), z.unknown()) })),
});

const preset = () => oxlintConfig.parse(JSON.parse(fs.readFileSync(OXLINT_OWNED, "utf8")));

const eslintName = (rule: string): string => rule.replace(/^typescript\//, "@typescript-eslint/").replace(/^vitest\//, `${VITEST_PLUGIN}/`);

describe("the owned oxlint preset", () => {
  it("sets the plan's rules and nothing else", () => {
    expect(Object.keys(preset().rules).sort()).toEqual([...PLAN_RULES].sort());
  });

  it("counts blank lines and not comments, at the harness's file limit", () => {
    expect(preset().rules["max-lines"]).toEqual(["error", { max: MAX_FILE_LINES, skipBlankLines: false, skipComments: true }]);
  });

  it("oxlint-owned values equal the constants", () => {
    const { rules, overrides } = preset();
    expect([rules["max-depth"], rules["max-params"], rules.complexity]).toEqual([
      ["error", { max: MAX_DEPTH }],
      ["error", { max: MAX_PARAMS }],
      ["error", { max: MAX_COMPLEXITY }],
    ]);
    expect(overrides[0]?.rules["max-lines-per-function"]).toEqual(["error", { max: MAX_FUNCTION_LINES, skipBlankLines: true, skipComments: true }]);
  });

  it("takes every setting from the ESLint preset's table, so both projects get the same rules", () => {
    const [source, typescript, test] = ["src/a.tsx", "src/a.ts", "src/a.test.ts"].map((probe) => expectedRules(probe));
    for (const [rule, setting] of Object.entries(preset().rules)) expect(setting, rule).toEqual(source?.[eslintName(rule)]);
    // .ts files only, then Vitest test files and the spec and setup files of Playwright in an e2e workspace, then Vitest's alone.
    expect(preset().overrides.map((override) => override.files)).toEqual([["**/*.ts"], TEST_FILES, VITEST_FILES]);
    const [tsOnly, tests] = preset().overrides;
    expect(tsOnly?.rules).toEqual({ "max-lines-per-function": typescript?.["max-lines-per-function"] });
    const owned = [...Object.keys(preset().rules), ...Object.keys(tsOnly?.rules ?? {})];
    const offInTests = owned.filter((rule) => (test?.[eslintName(rule)] ?? "off") === "off");
    expect(tests?.rules).toEqual(Object.fromEntries(offInTests.map((rule) => [rule, "off"])));
    expect(offInTests).toEqual(["typescript/no-non-null-assertion", "max-depth", "max-params", "complexity", "max-lines-per-function"]);
  });

  it("flags tests without an assertion and weak matchers in the files Vitest runs, as the ESLint preset does", () => {
    const vitest = preset().overrides[2];
    expect(preset().plugins).toEqual(["typescript", "vitest"]);
    const eslint = expectedRules("src/a.test.ts", "app", undefined, false, true);
    for (const [rule, setting] of Object.entries(vitest?.rules ?? {})) expect(setting, rule).toEqual(eslint[eslintName(rule)]);
    expect(Object.keys(vitest?.rules ?? {})).toEqual(["vitest/expect-expect", "vitest/no-restricted-matchers"]);
    expect(vitest?.rules["vitest/no-restricted-matchers"]).toEqual(["error", WEAK_MATCHERS]);
    const matched = (file: string): boolean => VITEST_FILES.some((glob) => path.posix.matchesGlob(file, glob));
    const flagged = [
      "src/a.test.ts",
      "scripts/a.test.ts",
      "apps/web/src/a.test.tsx",
      "src/modules/notes/domain/a.test.ts",
      "modules/notes/a.test.ts",
      "src/modules/notes/data/store.fixture.ts",
      "modules/notes/store.fixture.tsx",
    ];
    expect(flagged.filter(matched)).toEqual(flagged);
    expect(["e2e/login.test.ts", "apps/e2e/tests/login/login.test.ts", "apps/e2e/tests/login.fixture.ts", "test/unit.test.ts"].filter(matched)).toEqual([]);
  });

  it("lints with the harness's config, ignoring ignore files, as its own step", () => {
    expect(OXLINT_OWNED).toBe(path.join(import.meta.dirname, "../presets/oxlint-owned.json"));
    const step = oxc.lint.owned?.("/w", ["a.ts", "b.test.tsx"]);
    expect(step?.name).toBe("oxlint-owned");
    expect(step?.command).toEqual(["/w/node_modules/.bin/oxlint", "-c", OXLINT_OWNED, "-f", "json", "--no-error-on-unmatched-pattern", "a.ts", "b.test.tsx"]);
    const output = JSON.stringify({
      diagnostics: [{ message: "Unexpected any.", code: "typescript-eslint(no-explicit-any)", filename: "a.ts", labels: [{ span: { line: 2 } }] }],
    });
    expect(step?.findings(output, 1)).toEqual([{ rule: "no-explicit-any", file: "a.ts", line: 2, message: "Unexpected any." }]);
  });

  it("block 9aec2d: states the line limit, which oxlint 1.87.0 leaves in help", () => {
    const output = `{ "diagnostics": [{"message": "File has too many lines (260).","code": "eslint(max-lines)","severity": "error","help": "Maximum allowed is 250.","filename": "long.ts","labels": [{"span": {"offset": 6279,"length": 0,"line": 260,"column": 25}}]}] }`;
    expect(oxc.lint.owned?.("/w", ["long.ts"]).findings(output, 1)).toEqual([
      {
        rule: "max-lines",
        file: "long.ts",
        line: 260,
        message: `File has too many lines (260). (maximum 250 lines, blank lines count, comments do not). ${SPLIT_ADVICE}`,
      },
    ]);
    expect(oxc.lint.all("/w").findings(output, 1)[0]?.message).toBe(`File has too many lines (260). ${SPLIT_ADVICE}`);
  });
});

const OWNED_FILE = "packages/features/journal/src/server/services/journal.service.ts";
const OWNED_PAGE = `${MAKERKIT_ROUTE}/page.tsx`;
const KIT_FILE = "packages/features/accounts/src/server/api.ts";
const LEGACY_FILE = "packages/features/journal/src/server/services/old.service.ts";

function lintRepo() {
  const owned = [`${MAKERKIT_ROUTE}/`, "packages/features/journal/", "apps/web/supabase/"];
  const repo = makerkitRepo({
    "harness.config.ts": makerkitConfig(owned).replace("  owned:", '  legacy: "tooling/harness-legacy.json",\n  owned:'),
    "tooling/harness-legacy.json": `${JSON.stringify({ version: 1, files: [LEGACY_FILE] })}\n`,
    "node_modules/.bin/oxlint": "",
    "node_modules/.bin/oxfmt": "",
    "node_modules/.bin/tsc": "",
    "node_modules/.bin/vitest": "",
    "apps/web/node_modules/.bin/next": "",
    [OWNED_FILE]: 'import "server-only";\nexport const a = 1;\n',
    [OWNED_PAGE]: "export default function Page() {\n  return null;\n}\n",
    [LEGACY_FILE]: 'import "server-only";\nexport const b = 1;\n',
    "packages/ui/src/shadcn/card.tsx": "export const Card = () => null;\n",
  });
  const real = fs.realpathSync(repo.root);
  const steps: { name: string; cwd: string; files: string[] }[] = [];
  vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
    const cwd = path.relative(real, fs.realpathSync(step.cwd ?? real)) || ".";
    if (step.name.startsWith("oxlint")) steps.push({ name: step.name, cwd, files: step.command.filter((arg) => /\.tsx?$/.test(arg)) });
    return [];
  });
  return { repo, steps };
}

describe("the gates run the owned preset on owned and legacy files only", () => {
  it("fast: owned and legacy files get both passes, kit and vendored files only the project's", async () => {
    const { repo, steps } = lintRepo();
    const files = [OWNED_FILE, OWNED_PAGE, KIT_FILE, LEGACY_FILE, "packages/ui/src/shadcn/card.tsx", `${MAKERKIT_KIT_ROUTE}/page.tsx`];
    await fastGate(repo.root, files);
    expect(steps).toEqual([
      { name: "oxlint", cwd: "apps/web", files: ["app/[locale]/home/[account]/billing/page.tsx", "app/[locale]/home/[account]/journal/page.tsx"] },
      { name: "oxlint-owned", cwd: "apps/web", files: ["app/[locale]/home/[account]/journal/page.tsx"] },
      { name: "oxlint", cwd: "packages/features/accounts", files: ["src/server/api.ts"] },
      { name: "oxlint", cwd: "packages/features/journal", files: ["src/server/services/journal.service.ts", "src/server/services/old.service.ts"] },
      { name: "oxlint-owned", cwd: "packages/features/journal", files: ["src/server/services/journal.service.ts", "src/server/services/old.service.ts"] },
    ]);
  });

  it("fast: a kit-only change runs no owned pass", async () => {
    const { repo, steps } = lintRepo();
    await fastGate(repo.root, [KIT_FILE]);
    expect(steps.map((step) => step.name)).toEqual(["oxlint"]);
  });

  it("CI: the owned pass lists every owned and legacy source file of each workspace", async () => {
    const { repo, steps } = lintRepo();
    await ciGate(repo.root);
    expect(steps.filter((step) => step.name === "oxlint-owned")).toEqual([
      { name: "oxlint-owned", cwd: "apps/web", files: ["app/[locale]/home/[account]/journal/page.tsx"] },
      { name: "oxlint-owned", cwd: "packages/features/journal", files: ["src/server/services/journal.service.ts", "src/server/services/old.service.ts"] },
    ]);
    expect(steps.filter((step) => step.name === "oxlint").map((step) => step.cwd)).toEqual([
      "apps/web",
      "packages/features/accounts",
      "packages/features/journal",
    ]);
  });

  it("Done: an owned-rule finding on a changed legacy file blocks, as a lint finding does in a next-modules project", async () => {
    const { repo } = lintRepo();
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) =>
      step.name === "oxlint-owned"
        ? step.findings(
            JSON.stringify({
              diagnostics: [{ message: "Unexpected any.", code: "typescript-eslint(no-explicit-any)", filename: "src/server/services/old.service.ts" }],
            }),
            1,
          )
        : [],
    );
    repo.write(LEGACY_FILE, 'import "server-only";\nexport const b: any = 1;\n');
    const result = await doneGate(repo.root, [LEGACY_FILE]);
    expect(result.findings).toEqual([{ rule: "no-explicit-any", file: LEGACY_FILE, message: "Unexpected any." }]);
  });
});
