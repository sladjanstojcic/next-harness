import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { z } from "zod";
import { rootSchema } from "./root-config.ts";
import { ANALYSIS_NAMES, DEFAULT_TOOLS, SHAPE_NAMES, TOOL_SET_NAMES, toolsOf, type AnalysisName, type ShapeName, type ToolSetName } from "./shape-names.ts";

export type { ShapeName, ToolSetName, AnalysisName } from "./shape-names.ts";

export interface WorkspaceConfig {
  path: string;
  shape: ShapeName;
  tools?: ToolSetName;
  next?: boolean;
  /** A package script that runs the workspace's own tests; the gates run it instead of Vitest. */
  test?: string;
}

export interface HarnessConfig {
  workspaces: WorkspaceConfig[];
  owned?: string[];
  locked?: string[];
  legacy?: string;
  /** A list of the kit's files; with it, every file not listed is the project's own. */
  upstream?: string;
  /** With an upstream list: kit globs that change freely ("!" excludes), the register of other kit changes, and the kit's git ref. */
  kit?: { free: string[]; changes: string; ref: string };
  root?: { entries?: string[]; jsExceptions?: string[]; allow?: string[] };
  env?: "all" | "local";
  localDatabaseReset?: "user";
  analysis?: AnalysisName[];
  /** Packages, or scopes ending in "/", that open a backend connection; added to the harness's own list. */
  backendPackages?: string[];
  /** Command prefixes, such as "mm exec", whose command runs on a disposable machine: `rm-outside-repo` does not judge it. */
  remoteCommands?: string[];
  /** A fresh Supabase stack for the browser tests: the supabase workspace, and each app env name with its `supabase status` key. */
  e2eDatabase?: { supabase: string; env: Record<string, string> };
  /** How many minutes the gate gives one run of the browser tests, for a suite that the five it has by default do not fit. */
  e2eMinutes?: number;
}

/** Where a next-modules workspace keeps app/, modules/ and shared/: under src/, or at its own top. */
export type SourceRoot = "src/" | "";
export const SOURCE_AREAS: readonly string[] = ["app", "modules", "shared", "backend"];
/** Non-route files Next reads beside app/. */
export const BESIDE_APP: readonly string[] = ["proxy.ts", "instrumentation.ts", "instrumentation-client.ts"];

export interface WorkspaceEntry {
  path: string;
  shape: ShapeName;
  tools: ToolSetName;
  next: boolean;
  test?: string;
  /** Present, and empty, for a next-modules workspace with app/ at its top; absent means src/. */
  sourceRoot?: SourceRoot;
}

/** A Next app the gates build and run browser tests for: the one at the git root, or a next-modules workspace. A kit's app keeps its own build. */
export const buildsNext = (workspace: Pick<WorkspaceEntry, "path" | "shape" | "next">): boolean =>
  workspace.next && (workspace.path === "" || workspace.shape === "next-modules");

export const CONFIG_FILE = "harness.config.ts";

export const DEFAULT_CONFIG: HarnessConfig = {
  workspaces: [{ path: ".", shape: "next-modules", tools: "eslint-prettier", next: true }],
  analysis: ["depcruise", "knip", "jscpd"],
};

export function defineHarness(config: HarnessConfig): HarnessConfig {
  return config;
}

function normalise(workspace: string): string {
  const normalised = path.posix
    .normalize(workspace)
    .replace(/^(?:\.\/)+/, "")
    .replace(/\/+$/, "");
  return normalised === "." ? "" : normalised;
}

const workspacePath = z
  .string()
  .min(1)
  .refine((value) => !path.posix.isAbsolute(value) && !/^\.\.(?:\/|$)/.test(path.posix.normalize(value)), "must stay inside the repository")
  .refine((value) => !normalise(value).replace(/\/\*$/, "").includes("*"), 'may use "*" only as a final "/*"');
/** The refinement that refuses `next: true` on a shape that is not a Next app. */
const notNext = (shape: ShapeName): [(workspace: { shape: ShapeName; next?: boolean }) => boolean, { path: string[]; message: string }] => [
  (workspace) => workspace.shape !== shape || workspace.next !== true,
  { path: ["next"], message: `must not be true for the ${shape} shape, which is not a Next app` },
];
const schema = z.strictObject({
  workspaces: z
    .array(
      z
        .strictObject({
          path: workspacePath,
          shape: z.enum(SHAPE_NAMES),
          tools: z.enum(TOOL_SET_NAMES).exactOptional(),
          next: z.boolean().exactOptional(),
          test: z.string().min(1).exactOptional(),
        })
        .refine((workspace) => (workspace.shape !== "supabase" && workspace.shape !== "drizzle") || (workspace.tools ?? "none") === "none", {
          path: ["tools"],
          message: 'must be "none" for the supabase and drizzle shapes, which hold SQL only',
        })
        .refine(...notNext("e2e"))
        .refine((workspace) => workspace.shape !== "pocketbase" || workspace.tools !== "none", {
          path: ["tools"],
          message: 'must not be "none" for the pocketbase shape, which needs its lint and type check',
        })
        .refine(...notNext("pocketbase"))
        .refine(...notNext("electron-vite"))
        .refine(...notNext("vite-spa"))
        .refine(...notNext("node-service"))
        .refine(...notNext("node-client-server"))
        .refine(...notNext("scripts"))
        .refine((workspace) => workspace.test === undefined || (workspace.tools ?? DEFAULT_TOOLS[workspace.shape]) !== "none", {
          path: ["test"],
          message: 'needs a tool set; a workspace with tools: "none" runs no steps',
        }),
    )
    .min(1),
  owned: z.array(z.string().min(1)).exactOptional(),
  locked: z.array(z.string().min(1)).exactOptional(),
  legacy: z.string().min(1).exactOptional(),
  upstream: z.string().min(1).exactOptional(),
  kit: z.strictObject({ free: z.array(z.string().min(1)), changes: z.string().min(1), ref: z.string().min(1) }).exactOptional(),
  root: rootSchema,
  env: z.enum(["all", "local"]).exactOptional(),
  localDatabaseReset: z.literal("user").exactOptional(),
  analysis: z.array(z.enum(ANALYSIS_NAMES)).exactOptional(),
  backendPackages: z.array(z.string().min(1)).exactOptional(),
  remoteCommands: z.array(z.string().trim().min(1)).exactOptional(),
  e2eDatabase: z
    .strictObject({ supabase: workspacePath, env: z.record(z.string().regex(/^[A-Za-z_]\w*$/), z.string().regex(/^[A-Z][A-Z0-9_]*$/)) })
    .exactOptional(),
  e2eMinutes: z.number().int().min(1).max(30).exactOptional(),
});
const e2eDatabaseNamed = (config: z.infer<typeof schema>): boolean =>
  config.workspaces.some((entry) => entry.shape === "supabase" && normalise(entry.path) === normalise(config.e2eDatabase?.supabase ?? ""));
const checkedSchema = schema
  .refine((config) => config.e2eDatabase === undefined || e2eDatabaseNamed(config), {
    path: ["e2eDatabase", "supabase"],
    message: "must name a workspace with the supabase shape",
  })
  .refine((config) => config.kit === undefined || config.upstream !== undefined, { path: ["kit"], message: "needs an upstream list; set `upstream` first" });

export function loadConfig(gitRoot: string): HarnessConfig {
  const file = path.join(gitRoot, CONFIG_FILE);
  if (!fs.existsSync(file)) return DEFAULT_CONFIG;
  let exported: unknown;
  try {
    exported = createRequire(file)(file);
  } catch (error) {
    throw new Error(`${CONFIG_FILE}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (typeof exported === "object" && exported !== null && "default" in exported) exported = exported.default;
  else if (Object.prototype.toString.call(exported) === "[object Module]") throw new Error(`${CONFIG_FILE}: default export is missing`);
  const result = checkedSchema.safeParse(exported);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new Error(`${CONFIG_FILE}: ${issue?.path.map(String).join(".") || "default export"} ${issue?.message ?? "is invalid"}`);
}

function directories(gitRoot: string, parent: string): string[] {
  const dir = path.join(gitRoot, parent);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((item) => item.isDirectory() && !item.name.startsWith("."))
    .map((item) => (parent === "" ? item.name : `${parent}/${item.name}`))
    .sort();
}

/**
 * A next-modules workspace with app/ and no src/app/, as create-next-app without --src-dir and create-turbo write it, keeps
 * its code at its top; an empty workspace and one with src/app/ use src/. A folder counts once git lists a file under it,
 * tracked or untracked and not ignored: an empty folder from `mkdir` changes nothing, and every clone of a commit agrees.
 */
function detectSourceRoot(gitRoot: string, workspace: WorkspaceConfig, workspacePath: string): SourceRoot {
  if (workspace.shape !== "next-modules" || gitRoot === "") return "src/";
  const [app, srcApp] = ["app", "src/app"].map((folder) => `${path.posix.join(workspacePath, folder)}/`);
  const listed = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", app ?? "", srcApp ?? ""], {
    cwd: gitRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) return "src/";
  const files = listed.stdout.split("\0");
  const has = (folder = ""): boolean => files.some((file) => file.startsWith(folder));
  return has(app) && !has(srcApp) ? "" : "src/";
}

export const sourceRootOf = (workspace: WorkspaceEntry | undefined): SourceRoot => workspace?.sourceRoot ?? "src/";

/**
 * What depcruise and jscpd read of a workspace's application code: src/, or the areas and the files beside app/ at its
 * top. Only paths that exist, or are named in `soon` because the caller is about to create them: both tools fail on a missing one.
 */
export function sourcePaths(dir: string, root: SourceRoot, soon: readonly string[] = []): string[] {
  return (root === "" ? [...SOURCE_AREAS, ...BESIDE_APP] : ["src"]).filter((entry) => soon.includes(entry) || fs.existsSync(path.join(dir, entry)));
}

/** Whether a git-root-relative folder is one of the workspace's folders, without listing the disk. */
export function isWorkspaceFolder(workspace: WorkspaceConfig, folder: string): boolean {
  const normalised = normalise(workspace.path);
  if (!normalised.endsWith("/*")) return folder === normalised;
  const parent = normalised.slice(0, -2);
  if (parent !== "" && !folder.startsWith(`${parent}/`)) return false;
  const rest = parent === "" ? folder : folder.slice(parent.length + 1);
  return rest !== "" && !rest.includes("/") && !rest.startsWith(".");
}

/** A `/*` workspace covers the folders on disk, plus the folder of each of `files`: a file about to start a new package. */
export function expandWorkspaces(gitRoot: string, config: HarnessConfig, files: readonly string[] = []): WorkspaceEntry[] {
  return config.workspaces.flatMap((workspace) => {
    const normalised = normalise(workspace.path);
    const depth = normalised.split("/").length;
    const starting = files
      .map((file) => file.split("/"))
      .filter((parts) => parts.length > depth)
      .map((parts) => parts.slice(0, depth).join("/"))
      .filter((folder) => isWorkspaceFolder(workspace, folder));
    const paths = normalised.endsWith("/*") ? [...new Set([...directories(gitRoot, normalised.slice(0, -2)), ...starting])] : [normalised];
    return paths.map((workspacePath) => ({
      path: workspacePath,
      shape: workspace.shape,
      tools: toolsOf(workspace, config.workspaces),
      next: workspace.next ?? false,
      // A node-client-server workspace once named its node --test script here; its tests now run on Vitest.
      ...(workspace.test === undefined || workspace.shape === "node-client-server" ? {} : { test: workspace.test }),
      ...(detectSourceRoot(gitRoot, workspace, workspacePath) === "" ? { sourceRoot: "" as const } : {}),
    }));
  });
}

export function workspaceOf<T extends WorkspaceEntry>(entries: readonly T[], file: string): { entry: T; path: string } | undefined {
  let match: T | undefined;
  for (const entry of entries) {
    const contains = entry.path === "" || file === entry.path || file.startsWith(`${entry.path}/`);
    if (contains && (match === undefined || entry.path.length > match.path.length)) match = entry;
  }
  if (match === undefined) return undefined;
  return { entry: match, path: match.path === "" ? file : file.slice(match.path.length + 1) };
}

/** A package without src/ holds only configuration, such as create-turbo's typescript-config: no tool runs there. */
export const isConfigOnly = (gitRoot: string, workspace: WorkspaceEntry): boolean =>
  workspace.shape === "package" && !fs.existsSync(path.join(gitRoot, workspace.path, "src"));

/** depcruise, knip and jscpd run in the next-modules, electron-vite, vite-spa and both Node shapes, and in package; the others do not install them. */
const ANALYSED: readonly ShapeName[] = ["next-modules", "package", "electron-vite", "vite-spa", "node-service", "node-client-server"];
export function analysisOf(config: HarnessConfig, entry: WorkspaceEntry): AnalysisName[] {
  return ANALYSED.includes(entry.shape) ? (config.analysis ?? [...ANALYSIS_NAMES]) : [];
}
