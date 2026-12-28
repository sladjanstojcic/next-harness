import { checkClientModule, checkModuleFiles, TEST_FILE, type ClientModuleText, type ModuleLayout } from "../next-modules.ts";
import {
  checkSharedFolder,
  codeIndexBuilder,
  deny,
  GENERIC_FOLDERS,
  KEBAB,
  checkLibArea,
  libGenericDenial,
  onlyGitkeepHidden,
  PLAIN_SHAPE,
  untested,
  type PathVerdict,
  type SharedFolderText,
  type Shape,
} from "../shape.ts";
import { sharedLibAdvice } from "../limits.ts";
import { ALL_TOOL_CONFIG_NAMES, JS_TOOL_CONFIG_NAMES } from "../tool-config-names.ts";
import { electronContent } from "./content.ts";
import { ELECTRON_LAYOUT as LAYOUT } from "./source-rules.ts";

const ok: PathVerdict = { ok: true };
const RENDERER = "src/renderer/src/";
/** The config files electron-vite and electron-builder read; the lock covers them and every tsconfig*.json of the workspace. */
export const ELECTRON_CONFIGS = /^(?:electron\.vite\.config\.ts|electron-builder\.(?:ya?ml|json)|dev-app-update\.yml|tsconfig(?:\.[\w-]+)?\.json)$/;
const topFolders = ["src", "build", "resources", "e2e"];
const topEntries = [
  ...topFolders,
  "package.json",
  "components.json",
  ...ALL_TOOL_CONFIG_NAMES,
  ".dependency-cruiser.json",
  ".jscpd.json",
  ".prettierignore",
  ".env.example",
  "README.md",
  ".gitignore",
  "AGENTS.md",
  "CLAUDE.md",
];

const WHERE = `main-process features belong in src/main/modules/<module>/, the bridge in src/preload/, screens in ${RENDERER}modules/<module>/, renderer helpers in ${RENDERER}shared/ and the contract between the three in src/shared/ ${LAYOUT}`;
const name = (): PathVerdict => deny("file-name", `Use kebab-case file and folder names in src/ and e2e/ ${LAYOUT}`);
const generic = (folder: string, shared: string): PathVerdict =>
  deny("generic-folder", `Name the ${folder} subfolder after its area (e.g. storage/, notes/); code used across areas belongs in ${shared} ${LAYOUT}`);

/** A renderer module is a next-modules module without the server: no server.ts, server/ or actions/. */
const MODULE: ModuleLayout = {
  areaFolders: ["components", "domain", "hooks"],
  shapeAdvice: `Place module code in components/, domain/ or hooks/; expose it through index.ts, beside types.ts and schemas.ts ${LAYOUT}`,
  nestingAdvice: `components/, domain/ and hooks/ permit one area subfolder. Split a new ${RENDERER}modules/<module>/ for more depth ${LAYOUT}`,
  name,
  generic: (folder) => generic(`${folder}/`, `${RENDERER}shared/lib/`),
};

const MAIN_SHAPE = `src/main/ takes index.ts, app/, modules/<module>/ and lib/: a feature and its channel handlers belong in src/main/modules/<module>/ (handlers.ts, domain/, data/), the window and the registration of handlers in src/main/app/, and helpers every module uses in src/main/lib/ ${LAYOUT}`;

/** A main-process module is a node-service module whose routes are channels: handlers.ts in place of routes.ts. */
const MAIN_MODULE: ModuleLayout = {
  areaFolders: ["domain", "data"],
  shapeAdvice: `Place main-process module code in domain/ or data/; expose it through index.ts, beside handlers.ts, types.ts and schemas.ts. UI belongs in ${RENDERER}modules/<module>/ ${LAYOUT}`,
  nestingAdvice: `domain/ and data/ permit one area subfolder. Split a new src/main/modules/<module>/ for more depth ${LAYOUT}`,
  name,
  generic: (folder) => generic(`${folder}/`, "src/main/lib/"),
};

/**
 * One source path per folder and extension the shape allows code in, one per area subfolder level, a colocated test and
 * the fixed names; `{name}` takes a fresh token on each use.
 */
export const ELECTRON_PROBES: readonly string[] = [
  "src/main/index.ts",
  "src/main/app/{name}.ts",
  "src/main/app/{name}/{name}.ts",
  "src/main/lib/{name}.ts",
  "src/main/lib/{name}/{name}.ts",
  ...["index.ts", "handlers.ts", "types.ts", "schemas.ts", "domain/{name}.ts", "domain/{name}.test.ts", "domain/{name}/{name}.ts"].map(
    (file) => `src/main/modules/{name}/${file}`,
  ),
  ...["data/{name}.ts", "data/{name}/{name}.ts"].map((file) => `src/main/modules/{name}/${file}`),
  "src/preload/index.ts",
  "src/preload/{name}.ts",
  "src/preload/{name}/{name}.ts",
  "src/shared/{name}.ts",
  "src/shared/{name}/{name}.ts",
  "src/shared/{name}.test.ts",
  ...["main.tsx", "app.tsx"].map((file) => `${RENDERER}${file}`),
  ...["index.ts", "types.ts", "schemas.ts"].map((file) => `${RENDERER}modules/{name}/${file}`),
  ...["components/{name}.ts", "components/{name}.tsx", "components/{name}/{name}.tsx", "domain/{name}.ts", "domain/{name}/{name}.ts"].map(
    (file) => `${RENDERER}modules/{name}/${file}`,
  ),
  ...["domain/{name}.test.ts", "hooks/use-{name}.ts", "hooks/use-{name}.tsx", "hooks/{name}/use-{name}.ts"].map((file) => `${RENDERER}modules/{name}/${file}`),
  ...["components/{name}.tsx", "components/{name}/{name}.tsx", "lib/{name}.ts", "lib/{name}/{name}.ts", "hooks/{name}.ts", "hooks/{name}/{name}.ts"].map(
    (file) => `${RENDERER}shared/${file}`,
  ),
  "e2e/{name}.test.ts",
  "scripts/{name}.ts",
];

const tsOnly = (folder: string): PathVerdict =>
  deny("file-name", `Keep ${folder} for TypeScript (.ts); React, CSS and assets belong in src/renderer/ ${LAYOUT}`);

/** The contract: pure TypeScript, flat but for one level of area folders. */
function checkContract(inside: readonly string[]): PathVerdict {
  if (!(inside.at(-1) ?? "").endsWith(".ts")) return tsOnly("src/shared/");
  if (inside.length > 2) return deny("nesting", `src/shared/ permits one level of area folders; split a second area for more depth ${LAYOUT}`);
  return inside.length === 2 && GENERIC_FOLDERS.includes(inside[0] ?? "") ? generic("src/shared/", "src/shared/ itself") : ok;
}

const NAME_ADVICE = `Use kebab-case file and folder names in src/, e2e/, tooling/ and scripts/ ${LAYOUT}`;

/** The main process's helpers every module uses: one area subfolder, named after its topic. */
function checkMainLib(rest: readonly string[]): PathVerdict {
  if (rest.length > 2) return deny("nesting", `src/main/lib/ permits one area subfolder; a feature belongs in src/main/modules/<module>/ ${LAYOUT}`);
  return rest.length === 2 ? checkLibArea(rest[0] ?? "", "src/main/lib/", NAME_ADVICE, ` ${LAYOUT}`) : ok;
}

/** A folder of the main process or the bridge that is not a module: one area subfolder, named after its topic. */
function checkArea(rest: readonly string[], folder: string, purpose: string): PathVerdict {
  if (rest.length > 2) return deny("nesting", `${folder} permits one area subfolder; ${purpose} ${LAYOUT}`);
  return rest.length === 2 && GENERIC_FOLDERS.includes(rest[0] ?? "") ? generic(folder, "src/main/lib/ or src/shared/") : ok;
}

/** The main process: the entry, and app/, lib/ and modules laid out as a Node service's, each with one area subfolder. */
function checkMain(inside: readonly string[]): PathVerdict {
  const [folder = "", ...rest] = inside;
  const file = untested(inside.at(-1) ?? "");
  if (!file.endsWith(".ts")) return tsOnly("src/main/");
  if (rest.length === 0) return file === "index.ts" ? ok : deny("src-shape", MAIN_SHAPE);
  if (folder === "lib") return checkMainLib(rest);
  if (folder === "app")
    return checkArea(rest, "src/main/app/", "it holds the windows and the registration of handlers, and a feature belongs in src/main/modules/<module>/");
  if (folder !== "modules" || rest.length === 1) return deny("src-shape", MAIN_SHAPE);
  const [module = "", ...files] = rest;
  if (!KEBAB.test(module)) return name();
  if (files.length === 1 && file === "handlers.ts") return ok;
  if (files.length === 1 && file === "server.ts") return deny("module-shape", MAIN_MODULE.shapeAdvice);
  return checkModuleFiles(files, MAIN_MODULE);
}

const MODULE_TEXT: ClientModuleText = {
  noServer: `A renderer module has no server.ts, server/ or actions/: Node, the database and the network live in src/main/, and the renderer calls them through the API src/preload/ exposes ${LAYOUT}`,
  tsOnly: ["domain"],
  noJsx: () => `Keep domain/ for pure TypeScript (.ts); React UI belongs in components/ ${LAYOUT}`,
  layout: LAYOUT,
};

const SHARED_TEXT: SharedFolderText = {
  shape: `Put shared renderer code in ${RENDERER}shared/components/, lib/ or hooks/; generated primitives belong in shared/ui/ ${LAYOUT}`,
  nesting: `${RENDERER}shared/components/, ${RENDERER}shared/hooks/ and ${RENDERER}shared/lib/ permit one area subfolder. Move feature code into ${RENDERER}modules/<module>/ ${LAYOUT}`,
  name: NAME_ADVICE,
  generic: (folder) =>
    folder === "lib" ? libGenericDenial(`${RENDERER}shared/lib/`, ` ${LAYOUT}`) : generic(`${RENDERER}shared/${folder}/`, `${RENDERER}shared/lib/`),
};

function checkRenderer(inside: readonly string[]): PathVerdict {
  const file = inside.at(-1) ?? "";
  const top = `src/renderer/ takes index.html and src/; ${WHERE}`;
  if (inside.length === 1) return file.endsWith(".html") ? ok : deny("src-shape", top);
  if (inside[0] !== "src") return deny("src-shape", top);
  const [area, ...rest] = inside.slice(1);
  if (rest.length === 0) {
    if (["main.tsx", "app.tsx"].includes(untested(file)) || /\.(?:d\.ts|css)$/.test(file)) return ok;
    return deny("src-shape", `${RENDERER} takes main.tsx, app.tsx, env.d.ts and CSS files; ${WHERE}`);
  }
  if (area === "assets") {
    return /\.[cm]?[jt]sx?$/.test(file) ? deny("src-shape", `${RENDERER}assets/ holds images, fonts and CSS; ${WHERE}`) : ok;
  }
  if (area === "modules") return checkClientModule(rest.slice(1), MODULE, MODULE_TEXT);
  if (area === "shared") return checkSharedFolder(rest, SHARED_TEXT);
  return deny("src-shape", `Put feature code in ${RENDERER}modules/<module>/ and cross-cutting renderer code in ${RENDERER}shared/; ${WHERE}`);
}

function checkPath(path: string): PathVerdict {
  const [top, area, ...inside] = path.split("/");
  const named = [area ?? "", ...inside];
  if ((top !== "src" && top !== "e2e") || named.at(-1) === ".gitkeep") return ok;
  // Fonts and images keep the names they ship with.
  const assets = path.startsWith(`${RENDERER}assets/`);
  // A file's name is judged before its extensions, a folder's in full.
  const stem = (part: string, index: number): string => (index === named.length - 1 ? (part.split(".")[0] ?? "") : part);
  if (!assets && named.some((part, index) => !KEBAB.test(stem(part, index)))) return name();
  if (top === "e2e") return ok;
  if (inside.length > 0) {
    if (area === "main") return checkMain(inside);
    if (area === "preload") {
      if (!(inside.at(-1) ?? "").endsWith(".ts")) return tsOnly("src/preload/");
      return checkArea(inside, "src/preload/", `it holds the bridge only, and ${WHERE.replace(` ${LAYOUT}`, "")}`);
    }
    if (area === "renderer") return checkRenderer(inside);
    if (area === "shared") return checkContract(inside);
  }
  return deny("src-shape", `src/ takes main/, preload/, renderer/ and shared/: ${WHERE}`);
}

function codeIndex(workspaceDir: string): string[] {
  const { lines, section, folders, withAreas } = codeIndexBuilder(workspaceDir);
  section("src/shared (the contract between main, preload and renderer)", "src/shared", withAreas("src/shared"));
  for (const feature of folders("src/main/modules")) section(`main ${feature}`, `src/main/modules/${feature}`, ["index.ts"]);
  section("renderer shared/lib", `${RENDERER}shared/lib`, withAreas(`${RENDERER}shared/lib`));
  for (const feature of folders(`${RENDERER}modules`)) section(feature, `${RENDERER}modules/${feature}`, ["index.ts"]);
  return lines;
}

/** An Electron app built with electron-vite: three processes with different powers and the contract between them. */
export const electronVite: Shape = {
  ...PLAIN_SHAPE,
  name: "electron-vite",
  moduleRoot: RENDERER,
  sharedCode: (path) =>
    path.startsWith(RENDERER) ? `${RENDERER}shared/lib/ or ${RENDERER}shared/components/` : "src/main/lib/, or src/shared/ when the renderer needs it too",
  ciAdvice: `Fix application code where it belongs: ${WHERE}`,
  topEntries,
  topEntryPattern: ELECTRON_CONFIGS,
  topFolders,
  topAdvice: `Use an approved entry: application code belongs in src/, packaging assets in build/ and resources/, browser tests in e2e/, harness code in tooling/ and automation in scripts/ ${LAYOUT}`,
  jsAdvice: `Use TypeScript (.ts/.tsx); only a tool config that cannot be TypeScript may be JavaScript ${LAYOUT}`,
  nameAdvice: NAME_ADVICE,
  jsExceptions: JS_TOOL_CONFIG_NAMES,
  checkHidden: onlyGitkeepHidden(["src"], () => `Keep visible source files in src/; only .gitkeep may be hidden ${LAYOUT}`),
  checkPath,
  vendored: [`${RENDERER}shared/ui/`, `${RENDERER}shared/lib/utils.ts`],
  // No routes here: a file named page.tsx is a component like any other.
  limits: { ...PLAIN_SHAPE.limits, pageLines: Number.POSITIVE_INFINITY },
  folderGuidance(folder) {
    const sharing = "code several main modules use goes to src/main/lib/, and code the renderer needs too to src/shared/";
    if (/(?:^|\/)src\/main\/modules\/[^/]+\/(?:domain|data)$/.test(folder))
      return `Use one area subfolder, or split a new src/main/modules/<module>/; ${sharing} ${LAYOUT}`;
    const area = /(?:^|\/)src\/main\/modules\/[^/]+\/(domain|data)\/[^/]+$/.exec(folder);
    if (area)
      return `An area permits no subfolder: move part of it into a second area beside it in ${area[1]}/, or split a new src/main/modules/<module>/; ${sharing} ${LAYOUT}`;
    if (/(?:^|\/)src\/main\/app$/.test(folder)) return `Use one area subfolder, and move feature code into src/main/modules/<module>/; ${sharing} ${LAYOUT}`;
    const lib = sharedLibAdvice(folder, "src/main/lib/", "log.ts and open-external.ts") ?? sharedLibAdvice(folder, `${RENDERER}shared/lib/`, "utils.ts");
    if (lib !== undefined) return `${lib} ${LAYOUT}`;
    return `Use one area subfolder (in src/shared/, src/preload/, or a module's components/, domain/ or hooks/), or split a new ${RENDERER}modules/<module>/; code several renderer modules use goes to ${RENDERER}shared/, and code the main process needs too to src/shared/ ${LAYOUT}`;
  },
  sameNameScope(path) {
    if (!path.startsWith(`${RENDERER}modules/`) || TEST_FILE.test(path)) return undefined;
    const [feature, ...inside] = path.slice(`${RENDERER}modules/`.length).split("/");
    return inside.length === 0 || (inside.length === 1 && ["index.ts", "types.ts", "schemas.ts"].includes(inside[0] ?? "")) ? undefined : feature;
  },
  content: electronContent,
  codeIndex,
};
