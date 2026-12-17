import path from "node:path";
import { describe, expect, it } from "vitest";
import { runTool } from "../core/gates/run-tool.ts";
import { SPLIT_ADVICE } from "../shapes/limits.ts";
import { packageShape } from "../shapes/package.ts";
import { makeRepo } from "../testing/temp-repo.ts";
import { eslintPrettier, LINT_ENV } from "./eslint-prettier.ts";
import { CHECK_TIMEOUT_MS, FULL_LINT_TIMEOUT_MS } from "./tool-set.ts";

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

  it("report each unformatted file, and say so when Prettier could not read every file", () => {
    const report = eslintPrettier.format.report?.("/repo");
    const findings = (stdout: string, exitCode: number) => report?.findings(stdout, exitCode).map(({ rule, file }) => [rule, file]);
    expect(findings("src/a.ts\r\n\nsrc/b.ts\n", 1)).toEqual([
      ["prettier", "src/a.ts"],
      ["prettier", "src/b.ts"],
    ]);
    expect(findings("src/a.ts\n", 2)).toEqual([
      ["prettier", "src/a.ts"],
      ["prettier-failed", ""],
    ]);
    expect(findings("", 2)).toEqual([]);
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

  it("size findings carry the split advice, in the gates and in the CI report", async () => {
    const repo = makeRepo();
    const file = path.join(repo.root, "long.ts");
    const json = JSON.stringify([
      {
        filePath: file,
        messages: [
          { ruleId: "max-lines", severity: 2, message: "File has too many lines (251). Maximum allowed is 250", line: 251 },
          { ruleId: "max-lines-per-function", severity: 2, message: "Function has too many lines (90). Maximum allowed is 80", line: 3 },
          { ruleId: "no-console", severity: 2, message: "Unexpected console statement.", line: 4 },
        ],
      },
    ]);
    const lines = (step?: { findings(stdout: string, exitCode: number): { message: string }[] }): string[] =>
      step?.findings(json, 1).map((finding) => finding.message) ?? [];
    const expected = [
      `File has too many lines (251). Maximum allowed is 250. ${SPLIT_ADVICE}`,
      `Function has too many lines (90). Maximum allowed is 80. ${SPLIT_ADVICE}`,
      "Unexpected console statement.",
    ];
    expect(lines(eslintPrettier.lint.files(repo.root, ["long.ts"], false))).toEqual(expected);
    expect(lines(eslintPrettier.lint.report?.(repo.root))).toEqual(expected);
    const stylish = `\n${file}\n  251:1  error  File has too many lines (251). Maximum allowed is 250  max-lines\n\n1 problem (1 error, 0 warnings)\n`;
    const [failed] = await runTool(repo.root, {
      ...eslintPrettier.lint.all(repo.root),
      command: [process.execPath, "-e", `process.stdout.write(${JSON.stringify(stylish)}); process.exitCode = 1;`],
    });
    expect(failed?.message).toBe(`${stylish.trimEnd()}\n${SPLIT_ADVICE}`);
  });

  it("report a parse error under eslint, without a line when ESLint gives none, and leave out messages it turned off", () => {
    const json = JSON.stringify([
      {
        filePath: "/repo/src/a.ts",
        messages: [
          { ruleId: null, severity: 2, message: "Parsing error: ';' expected." },
          { ruleId: "no-console", severity: 0, message: "Unexpected console statement.", line: 4 },
        ],
      },
    ]);
    expect(eslintPrettier.lint.report?.("/repo").findings(json, 1)).toEqual([{ rule: "eslint", file: "src/a.ts", message: "Parsing error: ';' expected." }]);
  });

  it("explain a folder without an ESLint config by the init command, and leave other output to ESLint", () => {
    const { explain } = eslintPrettier.lint.all("/repo");
    expect(explain?.("Oops! Something went wrong! :(\nESLint couldn't find an eslint.config.(js|mjs|cjs) file.\n")).toBe(
      "This workspace has no ESLint config (eslint.config.*). Create it with `node tooling/harness/cli.ts init`, which writes the harness's config for every workspace that lacks one.",
    );
    expect(explain?.("/repo/src/a.ts\n  4:1  error  Unexpected console statement  no-console\n")).toBeUndefined();
  });
});

describe("the limits of the ESLint steps", () => {
  it("give the whole workspace's lint of check ci ten minutes, and keep a hook's steps inside the client's 300 s", () => {
    const dir = makeRepo({ "src/index.ts": "" }).root;
    expect(eslintPrettier.lint.all(dir).timeoutMs).toBe(FULL_LINT_TIMEOUT_MS);
    expect(eslintPrettier.lint.report?.(dir).timeoutMs).toBe(FULL_LINT_TIMEOUT_MS);
    expect(FULL_LINT_TIMEOUT_MS).toBe(600_000);
    expect(CHECK_TIMEOUT_MS).toBeLessThan(300_000);
  });
});
