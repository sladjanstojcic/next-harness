import path from "node:path";
import { z } from "zod";
import type { Finding } from "../core/audit/finding.ts";
import { listFiles } from "../core/audit/list-files.ts";
import { firstLines } from "../core/gates/run-tool.ts";
import { SPLIT_ADVICE } from "../shapes/limits.ts";
import { eslintPreset } from "./eslint/eslint-preset.ts";
import { bin, CHECK_TIMEOUT_MS, FULL_LINT_TIMEOUT_MS, relativePath, type ToolSet, withSplitAdvice } from "./tool-set.ts";
import { aliasesOf, fullTypecheck, incrementalTypecheck, reportTypecheck } from "./typescript.ts";
import { vitest } from "./vitest.ts";

/** ESLint's heap cap: typed lint peaked near 1.8 GB on the largest project, and a runaway stops here instead of filling swap. */
export const LINT_ENV = { NODE_OPTIONS: "--max-old-space-size=3072" };

const lintOutput = z.array(
  z.object({
    filePath: z.string(),
    messages: z.array(
      z.object({
        ruleId: z.string().nullable(),
        severity: z.number(),
        message: z.string(),
        line: z.number().optional(),
      }),
    ),
  }),
);

function eslintFindings(root: string, stdout: string): Finding[] {
  const parsed: unknown = JSON.parse(stdout);
  return lintOutput.parse(parsed).flatMap((result) =>
    result.messages
      .filter((message) => message.severity > 0)
      .map((message): Finding => ({
        rule: message.ruleId ?? "eslint",
        file: path.relative(root, result.filePath).split(path.sep).join("/"),
        ...(message.line === undefined ? {} : { line: message.line }),
        message: message.message,
      }))
      .map(withSplitAdvice),
  );
}

/**
 * ESLint's own text for a folder with no config runs to a screen; the fix is one command. CI without a legacy list
 * shows ESLint's own report, so a size finding there gets the split advice after it.
 */
function explain(output: string): string | undefined {
  if (/couldn't find an eslint\.config/i.test(output))
    return "This workspace has no ESLint config (eslint.config.*). Create it with `node tooling/harness/cli.ts init`, which writes the harness's config for every workspace that lacks one.";
  return /\smax-lines(?:-per-function)?$/m.test(output) ? `${firstLines(output).trimEnd()}\n${SPLIT_ADVICE}` : undefined;
}

/** One finding per path `prettier --list-different` prints; exit code 2 is a file Prettier could not read at all. */
function prettierFindings(dir: string, stdout: string, exitCode: number): Finding[] {
  const files = stdout.split(/\r?\n/).filter((line) => line.trim() !== "");
  const unformatted = files.map((line): Finding => ({ rule: "prettier", file: relativePath(dir, line.trim()), message: "Run prettier --write on this file." }));
  const failed: Finding = { rule: "prettier-failed", file: "", message: "prettier could not check every file; run prettier --check . for the error." };
  return exitCode > 1 && unformatted.length > 0 ? [...unformatted, failed] : unformatted;
}

/** A negated pattern per listed file the shape vendors, such as generated database types: a package has no .prettierignore to name them. */
const withoutVendored = (dir: string, vendored: RegExp | undefined): string[] =>
  vendored === undefined
    ? []
    : listFiles(dir)
        .filter((file) => vendored.test(file))
        .map((file) => `!${file}`);

export const eslintPrettier: ToolSet = {
  name: "eslint-prettier",
  format: {
    write: (dir, files) => ({ name: "prettier", command: [bin(dir, "prettier"), "--write", "--ignore-unknown", "--", ...files], findings: () => [] }),
    check: (dir, vendored) => ({
      name: "prettier",
      command: [bin(dir, "prettier"), "--check", ".", ...withoutVendored(dir, vendored)],
      timeoutMs: CHECK_TIMEOUT_MS,
      findings: () => [],
    }),
    report: (dir, vendored) => ({
      name: "prettier",
      command: [bin(dir, "prettier"), "--list-different", ".", ...withoutVendored(dir, vendored)],
      timeoutMs: CHECK_TIMEOUT_MS,
      findings: (stdout, exitCode) => prettierFindings(dir, stdout, exitCode),
    }),
  },
  lint: {
    files: (dir, files, fast) => ({
      name: "eslint",
      command: [...(fast ? ["/usr/bin/env", "HARNESS_FAST_LINT=1"] : []), bin(dir, "eslint"), "--format", "json", "--no-warn-ignored", "--", ...files],
      env: LINT_ENV,
      findings: (stdout) => eslintFindings(dir, stdout),
      explain,
    }),
    all: (dir) => ({
      name: "eslint",
      command: [bin(dir, "eslint"), ".", "--max-warnings", "0"],
      env: LINT_ENV,
      timeoutMs: FULL_LINT_TIMEOUT_MS,
      findings: () => [],
      explain,
    }),
    report: (dir) => ({
      name: "eslint",
      command: [bin(dir, "eslint"), ".", "--format", "json"],
      env: LINT_ENV,
      timeoutMs: FULL_LINT_TIMEOUT_MS,
      findings: (stdout) => eslintFindings(dir, stdout),
      explain,
    }),
    // The boundaries of an Electron project name its own aliases, read from its tsconfig projects.
    preset: (dir, workspace) => eslintPreset(dir, workspace, undefined, workspace.shape === "electron-vite" ? aliasesOf(dir) : undefined),
  },
  typecheck: { incremental: incrementalTypecheck, all: fullTypecheck, report: reportTypecheck },
  test: vitest,
};
