import fs from "node:fs";
import path from "node:path";
import { CONFIG_FILE, expandWorkspaces, loadConfig } from "../config.ts";
import { HARNESS_PACKAGE, harnessIsWorkspace } from "../core/init/bootstrap.ts";
import { GENERATED_TYPE_GLOBS, generatedTypesIn } from "../shapes/backend-folder.ts";
import { defaultProject, fromManifest, typeTests } from "./knip/manifest.ts";

/** Under src/, or at the top of a workspace without it; only the paths that exist are listed. */
const inSources = (paths: string[]): string[] => ["src/", ""].flatMap((root) => paths.map((file) => `${root}${file}`));
/** `!` marks a production entry, the only kind `knip --production` starts from; tests and build configs stay unmarked. */
const ENTRY = inSources(["shared/lib/env.ts!", "shared/lib/user-error.ts!", "shared/lib/format.ts!", "shared/lib/define-action.ts!", "shared/lib/log.ts!"]);
/** A glob is listed once the folder it names exists. */
const existsIn = (dir: string) => (pattern: string) => fs.existsSync(path.join(dir, pattern.replace(/!$/, "").replace(/\/[^/]*\*[^/]*$/, "")));
const IGNORE = inSources(["shared/ui/**", "shared/lib/utils.ts", ...GENERATED_TYPE_GLOBS.map((glob) => `backend/${glob}`)]);

export interface HarnessKnipOptions {
  /** A consumer skips the vendored harness; the harness's own repository analyses it. */
  harness?: "analyse" | "ignore";
}

/** The Knip settings the preset writes; Knip's own types stay with the project that installs it. */
export interface KnipWorkspace {
  next: true;
  entry: string[];
  ignore: string[];
  ignoreDependencies: string[];
  ignoreBinaries?: string[];
  project?: string[];
}

interface KnipWorkspaces {
  ignoreWorkspaces: string[];
  workspaces: Record<string, KnipWorkspace>;
}

/**
 * Knip for a next-modules workspace, run from its folder: Next entry points, the starter helpers as entries, vendored code
 * ignored. Only paths that exist and dependencies the workspace declares are listed, so knip has no stale entry to hint at.
 */
export function harnessKnipWorkspace({ harness = "ignore" }: HarnessKnipOptions = {}, dir = process.cwd()): KnipWorkspace {
  const exists = existsIn(dir);
  // The PocketBase VM loads hooks and migrations by name, and the folder's own oxlint and oxfmt check them: no import knip can see.
  const pocketbase = expandWorkspaces(dir, loadConfig(dir)).filter((workspace) => workspace.shape === "pocketbase");
  const { configs, lists } = fromManifest(dir, pocketbase.length > 0 ? ["oxfmt", "oxlint"] : []);
  return {
    next: true,
    entry: [...ENTRY.filter(exists), ...typeTests(dir)],
    ignore: [
      ...IGNORE.filter(exists),
      ...configs,
      ...[CONFIG_FILE].filter(exists),
      ...pocketbase.map((workspace) => `${workspace.path}/**`),
      ...(harness === "ignore" ? [`${HARNESS_PACKAGE}/**`] : []),
    ],
    ...lists,
    // Production mode starts from the `start` script alone, so the automation in scripts/ would be unused files there;
    // `!…!` applies only in production mode.
    ...(fs.existsSync(path.join(dir, "scripts")) ? { project: [defaultProject(dir), "!scripts/**!"] } : {}),
  };
}

/** The thin config's preset: where the harness is a workspace package, knip reads it as one, so the settings go to the root workspace. */
export function harnessKnip(dir = process.cwd()): KnipWorkspace | KnipWorkspaces {
  const workspace = harnessKnipWorkspace({}, dir);
  if (!harnessIsWorkspace(dir)) return workspace;
  return {
    ignoreWorkspaces: [HARNESS_PACKAGE],
    workspaces: { ".": { ...workspace, ignore: workspace.ignore.filter((glob) => !glob.startsWith(HARNESS_PACKAGE)) } },
  };
}

/** What the electron-vite build starts from, and the generated shadcn code beside the renderer's own. */
const ELECTRON_ENTRY = ["electron.vite.config.ts", "src/main/index.ts!", "src/preload/index.ts!", "src/renderer/index.html!", "src/renderer/src/main.tsx!"];
const ELECTRON_IGNORE = ["src/renderer/src/shared/ui/**", "src/renderer/src/shared/lib/utils.ts"];

type KnipApp = Omit<KnipWorkspace, "next"> & { project?: string[] };
type KnipAppPreset = KnipApp | { ignoreWorkspaces: string[]; workspaces: Record<string, KnipApp> };

/**
 * Knip for an app without Next, run from its folder: the build's entries, vendored code ignored. Only paths that exist and
 * dependencies the workspace declares are listed, as in a Next app.
 */
function appKnip(dir: string, entries: readonly string[], vendored: readonly string[], project: readonly string[] = []): KnipAppPreset {
  const exists = existsIn(dir);
  const { configs, lists } = fromManifest(dir);
  // harness.config.ts sits at this workspace's top, where such a project has no other workspace, and no file imports it;
  // a project limited to folders leaves it out already, and knip calls the entry stale.
  const workspace = {
    entry: [...entries.filter(exists), ...typeTests(dir)],
    ...(project.length === 0 ? {} : { project: project.filter((glob) => fs.existsSync(path.join(dir, glob.split("/")[0] ?? ""))) }),
    ignore: [...[...vendored, ...(project.length === 0 ? ["harness.config.ts"] : [])].filter(exists), ...configs],
    ...lists,
  };
  if (harnessIsWorkspace(dir)) return { ignoreWorkspaces: [HARNESS_PACKAGE], workspaces: { ".": workspace } };
  return { ...workspace, ignore: [...workspace.ignore, `${HARNESS_PACKAGE}/**`] };
}

/** Knip for an electron-vite workspace: the entries of the three processes and the build config. */
export function harnessKnipElectron(dir = process.cwd()): KnipAppPreset {
  return appKnip(dir, ELECTRON_ENTRY, ELECTRON_IGNORE);
}

/** What Vite builds from, and the generated shadcn code and backend types beside the app's own. */
const VITE_ENTRY = ["index.html!", "src/main.tsx!", "vite.config.ts"];
const VITE_IGNORE = ["src/shared/ui/**", "src/shared/lib/utils.ts", ...GENERATED_TYPE_GLOBS.map((glob) => `src/backend/${glob}`)];

/** Knip for a vite-spa workspace: the page, the module it loads and the build config. */
export function harnessKnipVite(dir = process.cwd()): KnipAppPreset {
  return appKnip(dir, VITE_ENTRY, VITE_IGNORE);
}

/** Knip for a node-service workspace: the service's entry and its optional worker, the generated backend types ignored. */
export function harnessKnipNode(dir = process.cwd()): KnipAppPreset {
  return appKnip(
    dir,
    ["src/main.ts!", "src/worker.ts!"],
    GENERATED_TYPE_GLOBS.map((glob) => `src/backend/${glob}`),
  );
}

/** Knip for a node-client-server workspace: each program in bin/, and the tests, which start a stand-in program by its path. */
export function harnessKnipClientServer(dir = process.cwd()): KnipAppPreset {
  return appKnip(dir, ["bin/*.ts!", "test/*.test.ts", "test/support/*.ts"], [], ["bin/**/*.ts!", "src/**/*.ts!", "test/**/*.ts"]);
}

/** The Knip settings for a package: no Next plugin, and the exports of its entry files are judged too. */
interface KnipPackage {
  entry: string[];
  includeEntryExports: true;
  ignore: string[];
  ignoreDependencies: string[];
  ignoreBinaries?: string[];
}

/** The files a package.json `exports` value points at: a string, or the string leaves of its conditions; patterns are knip's to expand. */
function exportTargets(value: unknown): string[] {
  if (typeof value === "string") return [value.replace(/^\.\//, "")];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(exportTargets) : [];
}

/**
 * Knip for a `package` workspace, run from its folder: the entries are the files its package.json `exports` point at,
 * and their exports are reported as well, since a package's public API is where unused code hides. Knip sees this
 * package only; the gate takes out the exports another workspace imports.
 */
export function harnessKnipPackage(dir = process.cwd()): KnipPackage {
  const file = path.join(dir, "package.json");
  const manifest: unknown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const exported = typeof manifest === "object" && manifest !== null && "exports" in manifest ? exportTargets(manifest.exports) : [];
  const { configs, lists } = fromManifest(dir);
  return {
    entry: [
      ...[...new Set(exported)].filter((target) => target.includes("*") || fs.existsSync(path.join(dir, target))).map((target) => `${target}!`),
      ...typeTests(dir),
    ],
    includeEntryExports: true,
    ignore: [...configs, ...generatedTypesIn(dir, "src/server")],
    ...lists,
  };
}
