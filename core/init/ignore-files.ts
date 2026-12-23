import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sourceRootOf, type ShapeName, type WorkspaceEntry } from "../../config.ts";
import { upstreamIn } from "../upstream.ts";
import { PLAYWRIGHT_OUTPUT } from "../../presets/e2e.ts";
import { GENERATED_TYPE_GLOBS } from "../../shapes/backend-folder.ts";
import { pocketbaseFolders } from "../../presets/workspace/own-tools.ts";
import { TOOL_CONFIG_NAMES } from "../../shapes/tool-config-names.ts";
import { writer, type Step } from "./files.ts";

export const IGNORED = [".next/", "test-results/"];
/** Stryker's report and sandbox where a mutation run is started by hand; the CI step keeps both in the state dir. */
export const MUTATION_IGNORED = ["reports/mutation/", ".stryker-tmp/"];
/** The build output of the shapes a bundler builds, electron-vite's and Vite's, and the build info `tsc` writes beside each composite project it checks; a Node service and a client and server have only the build info. */
export const BUNDLE_IGNORED: Partial<Record<ShapeName, readonly string[]>> = {
  "electron-vite": ["out/", "*.tsbuildinfo"],
  "vite-spa": ["dist/", "*.tsbuildinfo"],
  "node-service": ["*.tsbuildinfo"],
  "node-client-server": ["*.tsbuildinfo"],
};
/** pnpm links the harness's own dependencies here once it is a workspace package; create-next-app ignores only `/node_modules`. */
const HARNESS_MODULES = "tooling/harness/node_modules/";
/** The Playwright MCP server's logs and snapshots, written in the folder the agent session started in, which is the root in a monorepo too. */
const PLAYWRIGHT_MCP = ".playwright-mcp/";
/**
 * What the root .gitignore takes whatever the workspaces are: the harness's own packages, the browser tool's folder and,
 * beside a turbo.json, Turborepo's cache and logs, which it writes at the root and in each workspace and a project made
 * by hand does not ignore.
 */
export const rootIgnored = (root: string): string[] => [HARNESS_MODULES, PLAYWRIGHT_MCP, ...(fs.existsSync(path.join(root, "turbo.json")) ? [".turbo/"] : [])];
/** Files the format check must skip: in a pocketbase folder the vendored declarations, the build output and PocketBase's data, in an e2e folder Playwright's output, which a .gitignore above the folder does not hide from Prettier; elsewhere pnpm's own lockfile style, the vendored shadcn primitives, generated database types and the build output. */
export function prettierIgnored(workspace: WorkspaceEntry): string[] {
  if (workspace.shape === "pocketbase") return ["types/pocketbase*.d.ts", "dist", "pb_data"];
  if (workspace.shape === "e2e") return [...PLAYWRIGHT_OUTPUT];
  if (workspace.shape === "node-client-server" || workspace.shape === "scripts") return ["pnpm-lock.yaml"];
  if (workspace.shape === "electron-vite") return ["pnpm-lock.yaml", "src/renderer/src/shared/ui", "out", "dist"];
  const generated = GENERATED_TYPE_GLOBS.map((glob) => `${sourceRootOf(workspace)}backend/${glob}`);
  if (workspace.shape === "vite-spa") return ["pnpm-lock.yaml", "src/shared/ui", "dist", ...generated];
  if (workspace.shape === "node-service") return ["pnpm-lock.yaml", ...generated];
  return ["pnpm-lock.yaml", `${sourceRootOf(workspace)}shared/ui`, ...generated, ".next"];
}
/** A workspace file as an ignore line that matches only it: anchored at the folder, its pattern characters escaped. */
const literalLine = (file: string): string => `/${file.replace(/[*?[\]\\]/g, "\\$&")}`;

/** What a workspace's .prettierignore lists: the shape's entries, then the kit's files on the upstream list, so `prettier --write .` leaves them as the kit ships them. */
export const formatIgnored = (root: string, workspace: WorkspaceEntry): string[] => [
  ...prettierIgnored(workspace),
  ...upstreamIn(root, workspace.path).map(literalLine),
];

/**
 * The vendored harness and its locked config. A project's `prettier --write .`, `oxfmt` or `oxlint --fix` would rewrite
 * them in the project's style, which the lock then reports; formatting harness.config.ts is the user's, during an unlock.
 */
const HARNESS_IGNORED = ["tooling/harness", "harness.config.ts"];

/**
 * Appends the entries an ignore file lacks, keeping its lines; `isMissing` decides with the file as it stands. `replacing`
 * names the entry that takes the place of a line an older init wrote, which is rewritten where it stands.
 */
function ignoreFileStep(
  root: string,
  target: string,
  entries: readonly string[],
  isMissing: (entry: string, current: string) => boolean,
  replacing: (line: string, before: string) => string | undefined = () => undefined,
): Step {
  const file = path.join(root, target);
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const replaced: string[] = [];
  const current = before
    .split("\n")
    .map((line) => {
      const entry = replacing(line.trim(), before);
      if (entry === undefined) return line;
      replaced.push(`${line.trim()} → ${entry}`);
      return `${entry}${line.endsWith("\r") ? "\r" : ""}`;
    })
    .join("\n");
  const missing = entries.filter((entry) => isMissing(entry, current));
  if (missing.length === 0 && replaced.length === 0) return { target, status: "unchanged", detail: entries.join(", ") };
  const appended = missing.length === 0 ? "" : `${current === "" || current.endsWith("\n") ? "" : "\n"}${missing.join("\n")}\n`;
  return { target, status: before === "" ? "created" : "updated", detail: [...replaced, ...missing].join(", "), apply: writer(file, `${current}${appended}`) };
}

/** Appends to a folder's .gitignore the entries no ignore rule of the repository covers yet; entries are relative to that folder. */
export function gitignoreStep(root: string, folder: string, entries: readonly string[]): Step {
  const at = (file: string): string => (folder === "" ? file : `${folder}/${file}`);
  return ignoreFileStep(
    root,
    at(".gitignore"),
    entries,
    (entry) => spawnSync("git", ["check-ignore", "-q", "--no-index", at(entry)], { cwd: root, stdio: "ignore" }).status !== 0,
  );
}

/**
 * Appends the entries a gitignore-style file lacks; a listed entry counts with or without its leading or trailing slash.
 * An entry anchored at the root, `/name`, replaces the line `name` an older init wrote, which in gitignore syntax matches a
 * folder of the name at any depth; beside a listed `/name` that line is the user's and stays.
 */
export function ignoreEntriesStep(root: string, target: string, entries: readonly string[]): Step {
  const bare = (line: string): string => line.trim().replace(/^\/|\/$/g, "");
  const listed = (current: string): Set<string> => new Set(current.split(/\r?\n/).map(bare));
  const unanchored = new Map(entries.filter((entry) => /^\/[^/]+$/.test(entry)).map((entry) => [entry.slice(1), entry]));
  const anchoredIn = (entry: string, before: string): boolean => before.split(/\r?\n/).some((line) => line.trim().replace(/\/$/, "") === entry);
  return ignoreFileStep(
    root,
    target,
    entries,
    (entry, current) => !listed(current).has(bare(entry)),
    (line, before) => {
      const entry = unanchored.get(line);
      return entry === undefined || anchoredIn(entry, before) ? undefined : entry;
    },
  );
}

const LINTS_HARNESS = /,\s*harness:\s*["']lint["']/;
const ANALYSES_HARNESS = /\{\s*harness:\s*["']analyse["']\s*\}/;
/** An entry the template's Knip config gives the harness's own files. */
const HARNESS_ENTRY = /^[ \t]*["']tooling\/harness\/[^"'\n]*["'],?\r?\n/gm;
/** The template's Vitest config, which adds the harness's own tests to the preset's. */
const HARNESS_TESTS = /mergeConfig\((harnessVitest\([^)]*\)),\s*\{\s*test:\s*\{\s*include:\s*\["tooling\/\*\*\/\*\.test\.ts"\]\s*\}\s*\}\)/;
const MERGE_IMPORT = /^import \{ mergeConfig \} from "vitest\/config";\r?\n/m;

const rootConfig = (root: string, names: readonly string[]): string | undefined => names.find((name) => fs.existsSync(path.join(root, name)));

/** The root ESLint config, when it lints the harness as the project's own code. */
function harnessLinter(root: string): string | undefined {
  const name = rootConfig(root, TOOL_CONFIG_NAMES.eslint);
  return name !== undefined && LINTS_HARNESS.test(fs.readFileSync(path.join(root, name), "utf8")) ? name : undefined;
}

/** Whether the history records `git subtree add` of the harness, which a project from the template has and the harness's own repository does not. */
function takesHarnessSubtree(root: string): boolean {
  const log = spawnSync("git", ["log", "-1", "--format=%H", "--grep=^git-subtree-dir: tooling/harness$", "HEAD"], { cwd: root, encoding: "utf8" });
  return log.status === 0 && log.stdout.trim() !== "";
}

/** The repository that develops the harness formats and lints it as its own code: its root ESLint config says so, and it took no subtree of it. */
export function developsHarness(root: string): boolean {
  return harnessLinter(root) !== undefined && !takesHarnessSubtree(root);
}

/**
 * A project from the template keeps the template's ESLint, Knip and Vitest configs, which check and test the harness as
 * the project's own code. Once the harness is its subtree, init gives them the presets' defaults, which leave it out.
 */
export function templateConfigSteps(root: string): Step[] {
  const eslint = harnessLinter(root);
  if (eslint === undefined || !takesHarnessSubtree(root)) return [];
  const withoutTests = (text: string): string => {
    const next = text.replace(HARNESS_TESTS, "$1");
    return next.includes("mergeConfig(") ? next : next.replace(MERGE_IMPORT, "");
  };
  const edits: [string | undefined, (text: string) => string][] = [
    [eslint, (text) => text.replace(LINTS_HARNESS, "")],
    [rootConfig(root, TOOL_CONFIG_NAMES.knip), (text) => text.replace(ANALYSES_HARNESS, "").replace(HARNESS_ENTRY, "")],
    [rootConfig(root, TOOL_CONFIG_NAMES.vitest), withoutTests],
  ];
  return edits.flatMap(([name, edit]): Step[] => {
    if (name === undefined) return [];
    const file = path.join(root, name);
    const text = fs.readFileSync(file, "utf8");
    const next = edit(text);
    return next === text ? [] : [{ target: name, status: "updated", detail: "leaves the vendored harness to the harness", apply: writer(file, next) }];
  });
}

/**
 * The root ignore files: `.prettierignore`, which Prettier and oxfmt read, with the root workspace's entries, the
 * pocketbase folders and the harness; `.eslintignore`, which oxlint reads, with the harness when a workspace uses oxc.
 */
export function rootIgnoreSteps(root: string, workspaces: readonly WorkspaceEntry[]): Step[] {
  const harness = developsHarness(root) ? [] : HARNESS_IGNORED;
  const atRoot = workspaces.find((workspace) => workspace.path === "" && workspace.tools === "eslint-prettier");
  const formatted = atRoot === undefined ? [] : [...formatIgnored(root, atRoot), ...pocketbaseFolders(workspaces).map((folder) => `/${folder}`)];
  const prettier = [...formatted, ...harness];
  const oxlint = workspaces.some((workspace) => workspace.tools === "oxc") ? harness : [];
  return [
    ...(prettier.length === 0 ? [] : [ignoreEntriesStep(root, ".prettierignore", prettier)]),
    ...(oxlint.length === 0 ? [] : [ignoreEntriesStep(root, ".eslintignore", oxlint)]),
  ];
}
