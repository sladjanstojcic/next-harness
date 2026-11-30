import path from "node:path";
import { describe, expect, it } from "vitest";
import { runTool } from "../core/gates/run-tool.ts";
import { packageShape } from "../shapes/package.ts";
import { makeRepo } from "../testing/temp-repo.ts";
import { eslintPrettier, LINT_ENV } from "./eslint-prettier.ts";

const args = (step: { command: string[] }): string => step.command.slice(1).join(" ");

describe("the Prettier steps of the eslint-prettier tool set", () => {
  it("leave out each file the shape vendors, which a package has no .prettierignore for", () => {
    const repo = makeRepo({ "packages/db/src/server/database.types.ts": "", "packages/db/src/server/rows.ts": "", "packages/db/src/index.ts": "" });
    const dir = path.join(repo.root, "packages/db");
    const vendored = packageShape.vendoredPattern;
    const check = eslintPrettier.format.check(dir, vendored);
    expect("command" in check ? args(check) : "").toBe("--check . !src/server/database.types.ts");
    const report = eslintPrettier.format.report?.(dir, vendored);
    expect(report === undefined ? "" : args(report)).toBe("--list-different . !src/server/database.types.ts");
    const whole = eslintPrettier.format.check(dir);
    expect("command" in whole ? args(whole) : "").toBe("--check .");
  });
});

describe("the ESLint steps of the eslint-prettier tool set", () => {
  it("cap the heap of every ESLint run, through the runner's allowlisted environment", async () => {
    const repo = makeRepo();
    const steps = [eslintPrettier.lint.files(repo.root, ["a.ts"], true), eslintPrettier.lint.all(repo.root), eslintPrettier.lint.report?.(repo.root)];
    expect(steps.map((step) => step?.env)).toEqual([LINT_ENV, LINT_ENV, LINT_ENV]);
    const heap = "process.stdout.write(String(require('node:v8').getHeapStatistics().heap_size_limit / 1048576))";
    const findings = await runTool(repo.root, {
      ...eslintPrettier.lint.all(repo.root),
      command: [process.execPath, "-e", heap],
      findings: (stdout) => [{ rule: "heap", file: "", message: stdout }],
    });
    const megabytes = Number(findings[0]?.message);
    expect(megabytes).toBeGreaterThanOrEqual(3072);
    expect(megabytes).toBeLessThan(3400);
  });
});
