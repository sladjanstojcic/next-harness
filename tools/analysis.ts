import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sourcePaths, sourceRootOf, type ShapeName, type WorkspaceEntry } from "../config.ts";
import type { Finding } from "../core/audit/finding.ts";
import { shapeOf } from "../shapes/index.ts";
import { CLIENT_SERVER_LAYOUT } from "../shapes/client-server/source-rules.ts";
import type { ToolStep } from "../core/gates/run-tool.ts";
import { knipFindings, type UsedElsewhere } from "./analysis/knip-findings.ts";
import { presetImport } from "./eslint-preset.ts";
import { explainRun } from "./test-script.ts";
import { bin, CHECK_TIMEOUT_MS, relativePath } from "./tool-set.ts";
import { checksByProject, cruiserAliases } from "./typescript.ts";

const dependencyOutput = z.object({
  modules: z.array(
    z.object({
      source: z.string(),
      dependencies: z.array(
        z.object({
          resolved: z.string(),
          couldNotResolve: z.boolean(),
          coreModule: z.boolean(),
        }),
      ),
    }),
  ),
  summary: z.object({
    ruleSetUsed: z.object({ forbidden: z.array(z.object({ name: z.string(), comment: z.string().optional() })).optional() }).optional(),
    violations: z.array(
      z.object({
        rule: z.object({ name: z.string(), comment: z.string().optional() }),
        from: z.string(),
        to: z.string(),
      }),
    ),
  }),
});
const duplicateFile = z.object({ name: z.string(), start: z.number() });
const duplicateOutput = z.object({ duplicates: z.array(z.object({ firstFile: duplicateFile, secondFile: duplicateFile })) });
const declarations = z.record(z.string(), z.string()).default({});
const packageOutput = z.object({
  dependencies: declarations,
  devDependencies: declarations,
  peerDependencies: declarations,
  optionalDependencies: declarations,
});

function installedPackages(root: string): Set<string> {
  const value: unknown = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  return new Set(
    Object.values(packageOutput.parse(value))
      .flatMap((group) => Object.keys(group))
      .filter((name) => fs.existsSync(path.join(root, "node_modules", name, "package.json"))),
  );
}

function dependencyResult(root: string, workspace: WorkspaceEntry, stdout: string, changed: Set<string>): { findings: Finding[]; affected: Set<string> } {
  const value: unknown = JSON.parse(stdout);
  const result = dependencyOutput.parse(value);
  const installed = installedPackages(root);
  const affected = new Set(changed);
  const dependents = new Map<string, Set<string>>();
  for (const { source, dependencies } of result.modules) {
    const importer = relativePath(root, source);
    for (const dependency of dependencies) {
      if (dependency.coreModule) continue;
      if (dependency.couldNotResolve) {
        const specifier = dependency.resolved;
        const name = specifier
          .split("/")
          .slice(0, specifier.startsWith("@") ? 2 : 1)
          .join("/");
        if (specifier.startsWith(".") || specifier.startsWith("@/") || !installed.has(name)) affected.add(importer);
        continue;
      }
      const target = relativePath(root, dependency.resolved);
      const importers = dependents.get(target) ?? new Set<string>();
      importers.add(importer);
      dependents.set(target, importers);
    }
  }
  // Set iteration visits newly added importers too; each path is visited once, including cycles.
  for (const file of affected) {
    for (const importer of dependents.get(file) ?? []) affected.add(importer);
  }
  // The preset's comments name src/ paths; a workspace without src/ reads them with its own.
  const advice = (comment = "Keep imports within the module or use its public API; cross-cutting code belongs in src/shared/lib/."): string =>
    sourceRootOf(workspace) === "" ? comment.replaceAll("src/", "") : comment;
  // A violation names its rule without the rule's comment; the Electron, Vite and both Node presets' comments say which part may import what.
  const ownComments = checksByProject(workspace.shape) || ["node-service", "node-client-server"].includes(workspace.shape);
  const rules = ownComments ? (result.summary.ruleSetUsed?.forbidden ?? []) : [];
  const comments = new Map(rules.map(({ name, comment }) => [name, comment]));
  const findings = result.summary.violations.map(({ rule, from, to }) => ({
    rule: rule.name,
    file: relativePath(root, from),
    message: `${from} → ${to}. ${advice(rule.comment ?? comments.get(rule.name))}`,
  }));
  return { findings, affected };
}

function duplicateFindings(root: string, advice: string, reportFile: string): Finding[] {
  const value: unknown = JSON.parse(fs.readFileSync(reportFile, "utf8"));
  return duplicateOutput.parse(value).duplicates.flatMap(({ firstFile, secondFile }) => [
    {
      rule: "jscpd",
      file: relativePath(root, firstFile.name),
      line: firstFile.start,
      message: `Duplicates ${relativePath(root, secondFile.name)}:${secondFile.start}; ${advice}`,
    },
    {
      rule: "jscpd",
      file: relativePath(root, secondFile.name),
      line: secondFile.start,
      message: `Duplicates ${relativePath(root, firstFile.name)}:${firstFile.start}; ${advice}`,
    },
  ]);
}

const check = (dir: string, name: string, tool: string, args: string[], timeoutMs = CHECK_TIMEOUT_MS): ToolStep => ({
  name,
  command: [bin(dir, tool), ...args],
  timeoutMs,
  findings: () => [],
});

/** In a node-client-server workspace each side has modules and lib/, and src/shared/ holds only what both sides use. */
const duplicateAdvice = (workspace: WorkspaceEntry): string =>
  workspace.shape === "node-client-server"
    ? `share the implementation within the module, in the side's lib/ when several of its modules use it, or in src/shared/ when both sides use it ${CLIENT_SERVER_LAYOUT}`
    : `share the implementation within the module or in ${shapeOf(workspace.shape, sourceRootOf(workspace)).moduleRoot ?? sourceRootOf(workspace)}shared/lib/.`;
/** What depcruise and jscpd read: src/, or the areas and the files beside app/ that exist at the top of a workspace without src/. */
const sources = (dir: string, workspace: WorkspaceEntry): string[] => (sourceRootOf(workspace) === "" ? sourcePaths(dir, "") : ["src"]);

/** depcruise judges only what it reads, and fails on a folder that does not exist; jscpd leaves these out. */
export const cruisedBeside = (dir: string, workspace: WorkspaceEntry): string[] =>
  workspace.shape === "node-client-server" && fs.existsSync(path.join(dir, "test")) ? ["test"] : [];
const cruised = (dir: string, workspace: WorkspaceEntry): string[] => [
  ...sources(dir, workspace),
  ...cruisedBeside(dir, workspace),
  "--config",
  ".dependency-cruiser.json",
  ...cruiserAliases(dir, workspace),
];
/** Done reads JSON reports and maps findings to files; CI judges each tool by its exit code. */
export const depcruise = {
  // JSON depcruise exits zero even when its summary contains violations.
  report: (dir: string, workspace: WorkspaceEntry, changed: Set<string>, onResult: (affected: Set<string>) => void): ToolStep => ({
    name: "depcruise",
    command: [bin(dir, "depcruise"), ...cruised(dir, workspace), "--output-type", "json"],
    findings: (stdout) => {
      const result = dependencyResult(dir, workspace, stdout, changed);
      onResult(result.affected);
      return result.findings;
    },
  }),
  check: (dir: string, workspace: WorkspaceEntry): ToolStep => check(dir, "depcruise", "depcruise", cruised(dir, workspace)),
};

export const knip = {
  report: (dir: string): ToolStep => ({ name: "knip", command: [bin(dir, "knip"), "--reporter", "json"], findings: (stdout) => knipFindings(dir, stdout) }),
  /**
   * A package: knip reports every unused export of its entry files, and the gate takes out those another workspace
   * imports. The exit code then says nothing, so knip is asked not to set one; a crash still fails the parser.
   */
  package: (dir: string, usedElsewhere: () => UsedElsewhere): ToolStep => ({
    name: "knip",
    command: [bin(dir, "knip"), "--reporter", "json", "--no-exit-code"],
    findings: (stdout) => knipFindings(dir, stdout, usedElsewhere),
  }),
  check: (dir: string): ToolStep => check(dir, "knip", "knip", []),
  /**
   * Without the tests and their entries; CI only, see productionKnip. Judged by its report like a package's, since knip
   * counts a fixture beside the code as production code and the report leaves it out.
   */
  production: (dir: string, usedElsewhere?: () => UsedElsewhere): ToolStep => ({
    name: "knip-production",
    command: [bin(dir, "knip"), "--production", "--include", "exports,files", "--reporter", "json", "--no-exit-code"],
    findings: (stdout) => knipFindings(dir, stdout, usedElsewhere, true),
  }),
};

/** Where jscpd's report goes outside a Next app: a folder every project ignores, since it has no .next/ for the preset's. */
export const JSCPD_CACHE = "node_modules/.cache/jscpd";
/** The preset's own `output` is a Next app's .next/jscpd/; every other workspace names the cache instead. */
export const jscpdOutput = (shape: ShapeName): string[] => (shape === "next-modules" ? [] : ["--output", JSCPD_CACHE]);

/** The workspace's own .jscpd.json, or the harness preset; jscpd has no `extends`. */
function jscpdConfig(dir: string, workspacePath: string): string {
  return fs.existsSync(path.join(dir, ".jscpd.json")) ? ".jscpd.json" : presetImport(workspacePath, "jscpd.json");
}

export const jscpd = {
  report: (dir: string, output: string, workspace: WorkspaceEntry): ToolStep => ({
    name: "jscpd",
    command: [
      bin(dir, "jscpd"),
      ...[...sources(dir, workspace), "tooling"].filter((file) => fs.existsSync(path.join(dir, file))),
      "--config",
      jscpdConfig(dir, workspace.path),
      "--reporters",
      "json",
      "--output",
      output,
      "--absolute",
    ],
    findings: () => duplicateFindings(dir, duplicateAdvice(workspace), path.join(output, "jscpd-report.json")),
  }),
  check: (dir: string, workspace: WorkspaceEntry): ToolStep => {
    const folders = [...sources(dir, workspace), "tooling"].filter((file) => fs.existsSync(path.join(dir, file)));
    return check(dir, "jscpd", "jscpd", [...folders, "--config", jscpdConfig(dir, workspace.path), ...jscpdOutput(workspace.shape)]);
  },
};

export const build = (dir: string): ToolStep => check(dir, "build", "next", ["build"], 600_000);

/** An Electron app's production build of main, preload and renderer; packaging with electron-builder is the user's step. */
export const electronBuild = (dir: string): ToolStep => check(dir, "build", "electron-vite", ["build"], 600_000);

/** A Vite single-page app's production build into dist/. */
export const viteBuild = (dir: string): ToolStep => check(dir, "build", "vite", ["build"], 600_000);

/** The browser tests. A failing run is reported by the end of Playwright's report, where it names the failed tests. */
export const playwright = (dir: string): ToolStep => ({
  ...check(dir, "playwright", "playwright", ["test"], 300_000),
  explain: explainRun("Playwright"),
  reportsOnStdout: true,
});
