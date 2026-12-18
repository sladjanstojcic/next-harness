import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as auditor from "../audit/audit.ts";
import { SOURCE_PROBES } from "../../shapes/next-probes.ts";
import { normaliseProbes } from "../../testing/preset-fixture.ts";
import { isAbove, onFeature, PRICE } from "../../tools/analysis/stryker.fixture.ts";
import { CONFIG_RUNNER } from "../../tools/eslint/eslint-preset.ts";
import { makerkitRepo } from "../../testing/repos/makerkit-repo.ts";
import { PB, pocketbaseRepo } from "../../testing/repos/pocketbase-repo.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { ciGate, elapsed } from "./ci-gate.ts";
import * as runner from "./run-tool.ts";

afterEach(() => vi.restoreAllMocks());

const SMOKE = { "e2e/smoke.test.ts": "" };

describe("CI gate", () => {
  it("runs all checks in order with full typed lint even after middle failures, generating Next's route types before lint reads them", async () => {
    const repo = makeRepo({ ...SMOKE, "src/utils/date.ts": "export const today = 1;", "tooling/scripts/seed.ts": "" });
    const calls: string[] = [];
    const audit = vi.spyOn(auditor, "audit");
    audit.mockImplementation((root) => {
      calls.push("audit");
      return [{ rule: "src-shape", file: path.relative(root, path.join(root, "src/utils/date.ts")), message: "Put utilities in src/shared/lib/." }];
    });
    const run = vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
      calls.push(normaliseProbes([path.basename(step.command[0] ?? ""), ...step.command.slice(1)].join(" ")));
      return step.name === "knip" ? [{ rule: "knip-failed", file: "", message: "Unused exports" }] : [];
    });
    const result = await ciGate(repo.root);
    expect(calls).toEqual([
      "prettier --check .",
      "next typegen",
      "eslint . --max-warnings 0",
      ["node", CONFIG_RUNNER, path.join(repo.root, "node_modules/.bin/eslint"), ...SOURCE_PROBES.map((probe) => probe.replaceAll("{name}", "<probe>"))].join(
        " ",
      ),
      "tsc --noEmit",
      "audit",
      "depcruise src --config .dependency-cruiser.json",
      "knip",
      "jscpd src tooling --config ./tooling/harness/presets/jscpd.json",
      "knip --production --include exports,files --reporter json",
      "vitest run",
      "next build",
      "playwright test",
    ]);
    expect(run.mock.calls.every(([, step]) => !step.command.some((arg) => arg.includes("HARNESS_FAST_LINT")))).toBe(true);
    expect(result.passed).toBe(false);
    expect(result.preExisting).toEqual([]);
    expect(result.findings.map((finding) => finding.rule)).toEqual(["src-shape", "knip-failed"]);
    expect(result.report).toContain("src/shared/lib/");
    expect(result.report).toContain("Unused exports");
    expect(result.report).toContain("playwright: passed");
  });

  it("keeps a missing database test blocking even when lint on the same unchanged legacy file is tolerated", async () => {
    const unit = "src/shared/price.test.ts";
    const db = "src/shared/price.db.test.ts";
    const repo = makeRepo(
      {
        "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "makerkit-feature" }], legacy: "tooling/harness-legacy.json" };',
        "tooling/harness-legacy.json": JSON.stringify({ version: 1, files: [db] }),
        "package.json": JSON.stringify({ scripts: { "test:db": "vitest run --mode db" } }),
        [unit]: "",
        [db]: "",
      },
      { agents: true },
    );
    const lint = { rule: "no-console", file: db, message: "Old console call" };
    const modes: (string | undefined)[] = [];
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
      if (step.name === "oxlint") return [lint];
      if (step.name !== "test-not-run") return [];
      const index = step.command.indexOf("--mode");
      const mode = index < 0 ? "default" : step.command[index + 1];
      modes.push(mode);
      return step.findings(JSON.stringify(mode === "db" ? [] : [{ file: path.join(fs.realpathSync(repo.root), unit) }]), 0);
    });
    const result = await ciGate(repo.root);
    expect(modes).toEqual(["default", "db"]);
    expect(result.passed).toBe(false);
    expect(result.findings).toEqual([expect.objectContaining({ rule: "test-not-run", file: db })]);
    expect(result.preExisting).toContainEqual(lint);
  });

  it("reports every successful step", async () => {
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await ciGate(makeRepo(SMOKE, { agents: true }).root);
    expect(result.passed).toBe(true);
    expect(result.findings).toEqual([]);
    expect(result.report.match(/: passed/g)).toHaveLength(13);
  });

  it("tells progress each step as it ends, with its time, and each minute a long step runs", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
        if (step.name === "playwright") vi.advanceTimersByTime(125_000);
        return [];
      });
      const lines: string[] = [];
      await ciGate(makeRepo(SMOKE, { agents: true }).root, (line) => lines.push(line));
      expect(lines.filter((line) => line.endsWith("passed (0 s)"))).toHaveLength(12);
      expect(lines.slice(-3)).toEqual(["playwright: running, 1 min", "playwright: running, 2 min", "playwright: passed (2 min)"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("states a step's time in seconds under a minute and in whole minutes from then", () => {
    expect([elapsed(14_400), elapsed(59_000), elapsed(60_000), elapsed(419_000)]).toEqual(["14 s", "59 s", "1 min", "6 min"]);
  });

  it("keeps a root workspace holding git-ignored .next/ on the exit-code format check and lint, reporting the tool's own text", async () => {
    const repo = makeRepo({ ...SMOKE, ".gitignore": "node_modules/\n.next/\n", ".next/server/page.js": "x" }, { agents: true });
    const commands: string[] = [];
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
      commands.push([path.basename(step.command[0] ?? ""), ...step.command.slice(1)].join(" "));
      return step.name === "eslint" ? [{ rule: "eslint-failed", file: "", message: "src/app/page.tsx\n  1:1  error  no-console" }] : [];
    });
    const result = await ciGate(repo.root);
    expect(commands.slice(0, 3)).toEqual(["prettier --check .", "next typegen", "eslint . --max-warnings 0"]);
    expect(result.findings).toEqual([{ rule: "eslint-failed", file: "", message: "src/app/page.tsx\n  1:1  error  no-console" }]);
    expect(result.report).toContain("eslint: failed\n");
  });

  it("reports an audit exception and still reaches the browser step", async () => {
    vi.spyOn(auditor, "audit").mockImplementation(() => {
      throw new Error("Cannot read source");
    });
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await ciGate(makeRepo(SMOKE).root);
    expect(result.passed).toBe(false);
    expect(result.report).toContain("Cannot read source");
    expect(result.report).toContain("playwright: passed");
  });

  it("skips the browser step when the root Next workspace has no e2e/**/*.test.ts", async () => {
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await ciGate(makeRepo({ "e2e/helpers.ts": "" }, { agents: true }).root);
    expect(result.passed).toBe(true);
    expect(result.report).toContain("build: passed\nplaywright: skipped");
    expect(run.mock.calls.some(([, step]) => step.name === "playwright")).toBe(false);
  });

  it("takes the footer from the findings' shape and drops it when they span shapes", async () => {
    const NEXT_FOOTER = "Fix application code in src/modules/ or src/shared/";
    const app = "apps/web/lib/x.ts";
    const feature = "packages/features/journal/src/shared/x.ts";
    const audit = vi.spyOn(auditor, "audit");
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const repo = makerkitRepo();
    audit.mockReturnValue([{ rule: "max-lines", file: app, message: "Too long." }]);
    const auditSection = (report: string): string => report.split("audit: failed\n")[1]?.split(/\n\S+(?: \(\S+\))?: (?:passed|failed|skipped)/)[0] ?? "";
    const one = auditSection((await ciGate(repo.root)).report);
    expect(one).not.toContain(NEXT_FOOTER);
    expect(one).toContain("Fix app code in app/, components/, config/ and lib/, and feature code in packages/features/ (Makerkit layout).");
    audit.mockReturnValue([
      { rule: "max-lines", file: app, message: "Too long." },
      { rule: "max-lines", file: feature, message: "Too long." },
    ]);
    expect(auditSection((await ciGate(repo.root)).report)).toBe(`${app}:1 max-lines — Too long.\n${feature}:1 max-lines — Too long.`);
    audit.mockReturnValue([{ rule: "src-shape", file: "src/utils/x.ts", message: "Move it." }]);
    expect(auditSection((await ciGate(makeRepo(SMOKE).root)).report)).toContain(NEXT_FOOTER);
  });

  it("builds a vite-spa workspace with vite in its folder, an electron-vite one with electron-vite, and runs no Next step", async () => {
    const bins = ["prettier", "eslint", "tsc", "depcruise", "knip", "jscpd", "vitest", "vite", "electron-vite"];
    const repo = makeRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: "apps/web", shape: "vite-spa" }, { path: "apps/desk", shape: "electron-vite" }] };\n',
      "apps/web/src/main.tsx": "",
      "apps/desk/src/main/index.ts": "",
      ...Object.fromEntries(bins.map((tool) => [`node_modules/.bin/${tool}`, ""])),
    });
    const steps: string[] = [];
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
      steps.push(
        `${step.name}: ${[path.basename(step.command[0] ?? ""), ...step.command.slice(1)].join(" ")} in ${path.relative(repo.root, step.cwd ?? repo.root)}`,
      );
      return [];
    });
    await ciGate(repo.root);
    expect(steps.filter((step) => step.startsWith("build"))).toEqual(["build: vite build in apps/web", "build: electron-vite build in apps/desk"]);
    expect(steps.filter((step) => /^(typegen|next|playwright)\b/.test(step))).toEqual([]);
  });

  it("builds every next-modules Next app in its folder and runs its browser tests where it has some, and leaves a kit's app to its own build", async () => {
    const bins = ["prettier", "eslint", "tsc", "depcruise", "knip", "jscpd", "vitest", "next", "playwright", "oxlint", "oxfmt"];
    const workspaces = [
      '{ path: "apps/web", shape: "next-modules", next: true }',
      '{ path: "apps/docs", shape: "next-modules", next: true }',
      '{ path: "apps/kit", shape: "makerkit-app", next: true }',
    ];
    const repo = makeRepo({
      "harness.config.ts": `export default { workspaces: [${workspaces.join(", ")}] };\n`,
      "apps/web/src/app/page.tsx": "",
      "apps/web/e2e/smoke.test.ts": "",
      "apps/docs/src/app/page.tsx": "",
      "apps/kit/app/page.tsx": "",
      ...Object.fromEntries(bins.map((tool) => [`node_modules/.bin/${tool}`, ""])),
    });
    const steps: string[] = [];
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
      steps.push(
        `${step.name}: ${path.basename(step.command[0] ?? "")} ${step.command.slice(1).join(" ")} in ${path.relative(repo.root, step.cwd ?? repo.root)}`,
      );
      return step.name === "playwright" ? [{ rule: "playwright-failed", file: "", message: "1 failed" }] : [];
    });
    const result = await ciGate(repo.root);
    expect(steps.filter((step) => /^(build|playwright)\b/.test(step))).toEqual([
      "build: next build in apps/web",
      "playwright: playwright test in apps/web",
      "build: next build in apps/docs",
    ]);
    expect(result.passed).toBe(false);
    expect(result.report).toContain("build (apps/web): passed\nplaywright (apps/web): failed");
    expect(result.report).toContain("build (apps/docs): passed\nplaywright (apps/docs): skipped");
  });

  it("fails the mutation step without running it where a domain file changed and Stryker is not installed", async () => {
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    vi.spyOn(auditor, "audit").mockReturnValue([]);
    const repo = makeRepo(SMOKE);
    onFeature(repo, { [PRICE]: isAbove });
    const result = await ciGate(repo.root);
    expect(result.passed).toBe(false);
    expect(result.findings.map((finding) => finding.rule)).toEqual(["stryker-failed"]);
    expect(result.report).toContain("stryker: failed");
    expect(run.mock.calls.some(([, step]) => step.name === "stryker")).toBe(false);
  });

  it("skips the test step of a pocketbase workspace without a test script", async () => {
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const repo = pocketbaseRepo({ "node_modules/.bin/vitest": "" });
    const result = await ciGate(repo.root);
    expect(result.report.split("\n")).toContain(`test (${PB}): skipped (no test script)`);
    expect(run.mock.calls.some(([, step]) => step.name === "vitest" && step.cwd?.endsWith(`/${PB}`) === true)).toBe(false);
  });
});
