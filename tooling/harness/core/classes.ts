import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { HarnessConfig } from "../config.ts";
import type { PathRule } from "../shapes/shape.ts";
import type { Finding } from "./audit/finding.ts";
import { isVendoredIn, resolveHarness, type Harness } from "./path-check.ts";
import { isKitFile, isOwned } from "./upstream.ts";

export type PathClass = "owned" | "upstream" | "legacy" | "vendored";

export const legacyList = z.strictObject({ version: z.literal(1), files: z.array(z.string()) });

const PATH_RULES: Record<PathRule, true> = {
  "unknown-root": true,
  "src-shape": true,
  "app-file": true,
  "module-shape": true,
  "shared-shape": true,
  nesting: true,
  "generic-folder": true,
  "test-place": true,
  "file-name": true,
  "js-file": true,
  "hidden-file": true,
};

/** Rules the harness itself enforces; every other finding comes from a tool (tsc, lint, tests, dependency checks). */
export const HARNESS_RULES: ReadonlySet<string> = new Set([
  ...Object.keys(PATH_RULES),
  "folder-size",
  "folder-suffix-sibling",
  "one-file-folder",
  "duplicate-file-name",
  "tsconfig-strict",
  "tsconfig-node",
  "server-only",
  "use-server-placement",
  "use-client-placement",
  "client-imports-server",
  "index-exports",
  "thin-page",
  "domain-test",
  "layout-loading",
  "env-access",
  "error-text",
  "test-determinism",
  "duplicate-export",
  "inline-disable",
  "process-comment",
  "swallowed-error",
  "branch-coverage",
  "package-boundary",
  "backend-package",
  "node-import",
  "thin-route",
  "entry-side",
  "electron-security",
  "electron-bridge",
  "ipc-channel",
  "preload-bundle",
  "ui-stack",
  "eslint-version",
  "pb-entry-module",
  "pb-require-scope",
  "pb-require-path",
  "pb-shared-pure",
  "pb-boundary",
  "pb-not-to-test",
  "main-module-public-api",
  "main-lib-not-modules",
  "main-domain-no-node",
  "main-domain-pure",
  "module-public-api",
  "lib-not-modules",
  "domain-no-node",
  "domain-pure",
  "test-not-run",
]);

export const ALWAYS_BLOCKS = (finding: Finding): boolean =>
  [
    "agents-block",
    "harness-lock",
    "kit-changes",
    "legacy-append",
    "legacy-invalid",
    "migration-applied",
    "nested-lint-config",
    "preset-missing",
    "server-condition",
    "test-not-run",
  ].includes(finding.rule) || finding.rule.endsWith("-failed");

export function classify(file: string, harness: Harness, legacy: ReadonlySet<string>): PathClass {
  if (isVendoredIn(harness, file)) return "vendored";
  if (legacy.has(file)) return "legacy";
  const { upstream } = harness;
  if (upstream === undefined) return isOwned(file, harness.config.owned) ? "owned" : "upstream";
  return isKitFile(file, upstream, harness.config.owned) ? "upstream" : "owned";
}

/**
 * The workspace-relative files among `files` the harness's own lint rules judge: owned and legacy files, as ESLint does in
 * a next-modules project. The legacy list forgives harness findings, not tool findings.
 */
export function harnessLinted(harness: Harness, legacy: ReadonlySet<string>, workspacePath: string, files: readonly string[]): string[] {
  const judged: ReadonlySet<PathClass> = new Set(["owned", "legacy"]);
  return files.filter((file) => judged.has(classify(workspacePath === "" ? file : `${workspacePath}/${file}`, harness, legacy)));
}

function parseLegacy(gitRoot: string, legacy: string): Set<string> | "invalid" {
  const file = path.join(gitRoot, legacy);
  if (!fs.existsSync(file)) return new Set();
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // text that is not JSON fails the schema below, which reports the list as invalid
    parsed = undefined;
  }
  const result = legacyList.safeParse(parsed);
  return result.success ? new Set(result.data.files) : "invalid";
}

/** An invalid list grants nothing: every file is judged by its class as if the list were empty, and legacyInvalidFindings blocks. */
export function readLegacy(gitRoot: string, config: HarnessConfig): Set<string> {
  const files = config.legacy === undefined ? undefined : parseLegacy(gitRoot, config.legacy);
  return files instanceof Set ? files : new Set();
}

export function legacyInvalidFindings(gitRoot: string, config: HarnessConfig): Finding[] {
  const legacy = config.legacy;
  if (legacy === undefined || parseLegacy(gitRoot, legacy) !== "invalid") return [];
  const message = `${legacy} is not a valid legacy list: expected { "version": 1, "files": [paths] }. Restore it with \`git checkout -- ${legacy}\`; the list is locked.`;
  return [{ rule: "legacy-invalid", file: legacy, message }];
}

export const PRE_EXISTING_HEADING = "Pre-existing in legacy files (not blocking):";

/** Whole-repository audits: harness-rule findings on legacy files are reported as pre-existing and never fail. */
export function splitLegacy(gitRoot: string, findings: Finding[]): { blocking: Finding[]; preExisting: Finding[] } {
  const harness = resolveHarness(gitRoot);
  const legacy = readLegacy(gitRoot, harness.config);
  const isLegacy = (finding: Finding): boolean => HARNESS_RULES.has(finding.rule) && classify(finding.file, harness, legacy) === "legacy";
  return { blocking: findings.filter((finding) => !isLegacy(finding)), preExisting: findings.filter(isLegacy) };
}

/** Fast and post-command audits: harness rules judge owned files only; tool findings stay. */
export function dropUnownedHarnessFindings(gitRoot: string, findings: Finding[]): Finding[] {
  const harness = resolveHarness(gitRoot);
  const legacy = readLegacy(gitRoot, harness.config);
  return findings.filter((finding) => !HARNESS_RULES.has(finding.rule) || classify(finding.file, harness, legacy) === "owned");
}
