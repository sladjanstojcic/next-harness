import { describe, expect, it } from "vitest";
import { resolveHarness } from "../path-check.ts";
import { PB, POCKETBASE_PROJECT, pocketbaseRepo } from "../../testing/repos/pocketbase-repo.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { toolWorkspaces } from "../../tools/index.ts";
import { analysisSteps, checkSteps, knipStep, productionKnip, summarizePreExisting, testStep } from "./ci-steps.ts";

const E2E = "apps/e2e";

function groupOf(root: string, workspacePath: string) {
  const group = toolWorkspaces(root, resolveHarness(root).workspaces).find(({ workspace }) => workspace.path === workspacePath);
  if (group === undefined) throw new Error(`no tool workspace at ${workspacePath}`);
  return group;
}

const stepOf = (root: string, workspacePath: string) => testStep(root, groupOf(root, workspacePath));
const VENDORED = "types/pocketbase-0.40.5.d.ts";

const withTest = `export default {
  workspaces: [
    { path: ".", shape: "next-modules", next: true },
    { path: "pocketbase", shape: "pocketbase", tools: "oxc", test: "test:pocketbase" },
  ],
  root: { entries: ["pocketbase"] },
};
`;

describe("reports outside the blocking scope", () => {
  it("counts files separately from findings and applies the sample limit to each group", () => {
    const first = { file: "src/a.ts", rule: "unused", message: "Unused value" };
    const second = { ...first, line: 2, message: "Another unused value" };
    const other = { file: "src/b.ts", rule: "duplicate", message: "Repeated code" };
    const groups = new Map([
      ["unused", [first, second]],
      ["duplicate", [other]],
    ]);
    const short = summarizePreExisting(groups, 1);
    expect(short).toContain("unused: 2 findings in 1 file");
    expect(short).toContain("duplicate: 1 finding in 1 file");
    expect(short).toContain(first.message);
    expect(short).toContain(other.message);
    expect(short).not.toContain(second.message);
    expect(short).toContain("1 more");
    const full = summarizePreExisting(groups);
    expect(full).toContain(second.message);
    expect(full).not.toContain("not listed");
  });

  it("requests per-file JSON from each analysis tool only when the gate must separate findings", () => {
    const { root } = makeRepo({ "src/shared/lib/a.ts": "export {};\n" });
    const harness = resolveHarness(root);
    for (const perFile of [true, false]) {
      const steps = analysisSteps(root, harness, groupOf(root, ""), perFile, root);
      expect(steps.map((step) => step.name)).toEqual(["depcruise", "knip", "jscpd"]);
      for (const step of steps) expect("command" in step && step.command.includes("json")).toBe(perFile);
    }
  });
});

describe("testStep", () => {
  it("skips a pocketbase workspace without a test script", () => {
    expect(stepOf(pocketbaseRepo().root, PB)).toEqual({ name: "test", skipped: "no test script" });
  });

  it("runs a pocketbase workspace's own test script", () => {
    const step = stepOf(pocketbaseRepo({ "harness.config.ts": withTest }).root, PB);
    expect("command" in step ? step.command.at(-1) : step).toBe("test:pocketbase");
  });

  it("keeps Vitest for an e2e workspace without a test script", () => {
    const repo = makeRepo({
      "harness.config.ts": `export default { workspaces: [{ path: "apps/web", shape: "makerkit-app", next: true }, { path: "${E2E}", shape: "e2e" }], root: { entries: ["apps"] } };\n`,
      "apps/web/package.json": "{}\n",
      [`${E2E}/package.json`]: "{}\n",
    });
    expect(stepOf(repo.root, E2E)).toMatchObject({ name: "vitest" });
  });
});

describe("checkSteps", () => {
  it("leaves a pocketbase workspace's vendored declarations out of the format check and the lint", () => {
    const repo = pocketbaseRepo({ [`${PB}/${VENDORED}`]: "declare const $app: unknown;\n", [`${PB}/types/own.d.ts`]: "export {};\n" });
    for (const perFile of [false, true]) {
      const { format, lint } = checkSteps(groupOf(repo.root, PB), perFile);
      const command = "command" in format ? format.command : [];
      expect(command).not.toContain(VENDORED);
      expect(command).toContain("types/own.d.ts");
      expect(lint.command.slice(-2)).toEqual(["--ignore-pattern", VENDORED]);
    }
  });

  it("leaves the JSON drizzle-kit rewrites out of the format check of the workspace around a drizzle folder", () => {
    const repo = makeRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "next-modules", next: true }, { path: "drizzle", shape: "drizzle" }] };\n',
      "drizzle/0000_create_notes.sql": "CREATE TABLE notes (id serial);\n",
      "drizzle/meta/_journal.json": "{}\n",
      "drizzle/meta/0000_snapshot.json": "{}\n",
      "src/shared/lib/meta/settings.json": "{}\n",
    });
    for (const perFile of [false, true]) {
      const { format } = checkSteps(groupOf(repo.root, ""), perFile);
      const command = "command" in format ? format.command : [];
      expect(command).toEqual(expect.arrayContaining(["!drizzle/meta/_journal.json", "!drizzle/meta/0000_snapshot.json"]));
      expect(command).not.toContain("!src/shared/lib/meta/settings.json");
    }
  });

  it("runs no format check where every source file is vendored, so oxfmt cannot fall back to the whole folder", () => {
    const repo = makeRepo({
      "harness.config.ts": POCKETBASE_PROJECT["harness.config.ts"] ?? "",
      [`${PB}/tsconfig.json`]: '{ "compilerOptions": { "strict": true } }\n',
      [`${PB}/${VENDORED}`]: "declare const $app: unknown;\n",
    });
    for (const perFile of [false, true]) {
      expect(checkSteps(groupOf(repo.root, PB), perFile).format).toEqual({ name: "oxfmt", skipped: "no source files" });
    }
  });

  it("lints an e2e workspace with no ignore pattern", () => {
    const repo = makeRepo({
      "harness.config.ts": `export default { workspaces: [{ path: "apps/web", shape: "makerkit-app", next: true }, { path: "${E2E}", shape: "e2e", tools: "oxc" }], root: { entries: ["apps"] } };\n`,
      "apps/web/package.json": "{}\n",
      [`${E2E}/package.json`]: "{}\n",
    });
    expect(checkSteps(groupOf(repo.root, E2E), false).lint.command).not.toContain("--ignore-pattern");
  });

  it("still runs oxfmt with no paths in a source-empty e2e workspace", () => {
    const repo = makeRepo({
      "harness.config.ts": `export default { workspaces: [{ path: "apps/web", shape: "makerkit-app", next: true }, { path: "${E2E}", shape: "e2e", tools: "oxc" }], root: { entries: ["apps"] } };\n`,
      "apps/web/package.json": "{}\n",
      [`${E2E}/package.json`]: "{}\n",
    });
    for (const perFile of [false, true]) {
      const { format } = checkSteps(groupOf(repo.root, E2E), perFile);
      expect("command" in format ? format.command.slice(1) : format).toEqual(["--list-different", "--no-error-on-unmatched-pattern"]);
    }
  });
});

describe("productionKnip", () => {
  const PRODUCTION = ["--production", "--include", "exports,files", "--reporter", "json"];
  const workspaces = (config: string) =>
    makeRepo({
      "harness.config.ts": `export default { workspaces: [${config}], root: { entries: ["apps", "packages"] } };\n`,
      "apps/web/package.json": "{}\n",
      "packages/ui/src/index.ts": "",
    });
  const steps = (root: string, workspacePath: string) => productionKnip(root, resolveHarness(root), groupOf(root, workspacePath));

  it("judges an app's exports without its tests, by the report", () => {
    const repo = workspaces('{ path: "apps/web", shape: "next-modules", next: true }');
    expect(steps(repo.root, "apps/web").map(({ name, command }) => [name, command.slice(1)])).toEqual([["knip-production", PRODUCTION]]);
  });

  it("asks a package's knip for no exit code, since the gate takes out what other workspaces import", () => {
    const repo = workspaces('{ path: "apps/web", shape: "next-modules", next: true }, { path: "packages/ui", shape: "package" }');
    expect(steps(repo.root, "packages/ui").map(({ command }) => command.slice(1))).toEqual([[...PRODUCTION, "--no-exit-code"]]);
  });

  it("counts no test or fixture of another workspace as a production caller of a package, while the ordinary step does", () => {
    const repo = workspaces('{ path: "apps/web", shape: "next-modules", next: true }, { path: "packages/ui", shape: "package" }');
    repo.write("packages/ui/package.json", JSON.stringify({ name: "@acme/ui", exports: { ".": "./src/index.ts" } }));
    repo.write("apps/web/src/shared/lib/clock.fixture.ts", 'import { byFixture } from "@acme/ui";\nexport const clock = byFixture;\n');
    repo.write("apps/web/src/shared/lib/clock.test.ts", 'import { byTest } from "@acme/ui";\nexport const tick = byTest;\n');
    repo.write("apps/web/src/shared/lib/clock.ts", 'import { byCode } from "@acme/ui";\nexport const now = byCode;\n');
    const report = JSON.stringify({ issues: [{ file: "src/index.ts", exports: ["byFixture", "byTest", "byCode"].map((name) => ({ name, line: 1 })) }] });
    const unused = (step: { findings: (stdout: string, code: number) => { message: string }[] }) =>
      step.findings(report, 0).map(({ message }) => message.split(". ")[0]);
    const [production] = steps(repo.root, "packages/ui");
    if (production === undefined) throw new Error("no knip-production step");
    expect(unused(production)).toEqual(["unused export byFixture", "unused export byTest"]);
    expect(unused(knipStep(repo.root, groupOf(repo.root, "packages/ui"), true))).toEqual([]);
  });

  it("runs nowhere knip does not", () => {
    const repo = makeRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "next-modules", next: true }], analysis: ["depcruise"] };\n',
    });
    expect(steps(repo.root, "")).toEqual([]);
  });
});
