import { checkBackendFolder, GENERATED_TYPES } from "../backend-folder.ts";
import { checkClientModule, TEST_FILE, type ClientModuleText, type ModuleLayout } from "../next-modules.ts";
import {
  backendModulesIndex,
  checkSharedFolder,
  deny,
  libGenericDenial,
  onlyGitkeepHidden,
  PLAIN_SHAPE,
  ROUTE_SEGMENT,
  type PathVerdict,
  type SharedFolderText,
  type Shape,
} from "../shape.ts";
import { sharedLibAdvice } from "../limits.ts";
import { ALL_TOOL_CONFIG_NAMES, INTEGRATION_TEST, JS_TOOL_CONFIG_NAMES, OWN_VITEST_CONFIG } from "../tool-config-names.ts";
import { viteContent } from "./content.ts";
import { VITE_LAYOUT as LAYOUT } from "./source-rules.ts";

const ok: PathVerdict = { ok: true };
/** The config files Vite and TypeScript read; the lock covers them. create-vite writes tsconfig.app.json and tsconfig.node.json. */
export const VITE_CONFIGS = /^(?:vite\.config\.ts|tsconfig(?:\.[\w-]+)?\.json)$/;
const TOP_PATTERN = new RegExp(`${VITE_CONFIGS.source}|${OWN_VITEST_CONFIG.source}`);
const topFolders = ["src", "public", "e2e"];
const topEntries = [
  ...topFolders,
  "index.html",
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

const WHERE = `routes belong in src/app/, feature code in src/modules/<module>/, the backend client in src/backend/ and cross-cutting code in src/shared/ ${LAYOUT}`;
const ROUTE_FILES: readonly string[] = ["page.tsx", "layout.tsx", "error.tsx", "not-found.tsx"];
const generic = (folder: string): PathVerdict =>
  deny("generic-folder", `Name the ${folder} subfolder after its area (e.g. pricing/, drafts/); code used across modules belongs in src/shared/lib/ ${LAYOUT}`);
const untested = (file: string): string => file.replace(/\.test(\.tsx?)$/, "$1");

/** A module without the server: no server.ts, server/ or actions/; data/ holds its calls to the backend, and hooks/ is flat. */
const MODULE: ModuleLayout = {
  areaFolders: ["components", "domain", "data"],
  flatFolders: ["hooks"],
  shapeAdvice: `Place module code in components/, domain/, hooks/ or data/; expose it through index.ts, beside types.ts and schemas.ts ${LAYOUT}`,
  nestingAdvice: `Keep hooks/ flat; components/, domain/ and data/ permit one area subfolder. Split a new src/modules/<module>/ for more depth ${LAYOUT}`,
  name: () => deny("file-name", `Use kebab-case names in src/modules/ ${LAYOUT}`),
  generic: (folder) => generic(`${folder}/`),
};

/**
 * One source path per folder and extension the shape allows code in, one per area subfolder level, a colocated test and
 * the fixed names; `{name}` takes a fresh token on each use.
 */
export const VITE_PROBES: readonly string[] = [
  "src/main.tsx",
  "src/app/router.tsx",
  "src/app/page.tsx",
  "src/app/{name}/page.tsx",
  "src/app/[{name}]/page.tsx",
  "src/backend/{name}.ts",
  "src/backend/{name}.test.ts",
  ...["index.ts", "types.ts", "schemas.ts"].map((file) => `src/modules/{name}/${file}`),
  ...["components/{name}.ts", "components/{name}.tsx", "components/{name}/{name}.tsx", "domain/{name}.ts", "domain/{name}/{name}.ts"].map(
    (file) => `src/modules/{name}/${file}`,
  ),
  ...["domain/{name}.test.ts", "hooks/use-{name}.ts", "hooks/use-{name}.tsx", "data/{name}.ts", "data/{name}/{name}.ts"].map(
    (file) => `src/modules/{name}/${file}`,
  ),
  ...["components/{name}.tsx", "components/{name}/{name}.tsx", "lib/{name}.ts", "lib/{name}/{name}.ts", "hooks/{name}.ts"].map((file) => `src/shared/${file}`),
  "e2e/{name}.test.ts",
  "scripts/{name}.ts",
];

/** Next's parameter and group folders mean the same here; its parallel (@slot) and intercepting ((.)x) routes do not exist. */
const isRouteSegment = (part: string): boolean => ROUTE_SEGMENT.test(part) && !part.startsWith("@") && !part.startsWith("(.");

function checkApp(inside: readonly string[]): PathVerdict {
  const file = inside.at(-1) ?? "";
  if (ROUTE_FILES.includes(file) || (inside.length === 1 && file === "router.tsx")) return ok;
  const files = "router.tsx at its top and page.tsx, layout.tsx, error.tsx and not-found.tsx in each route folder";
  return deny("app-file", `src/app/ takes ${files}; move other UI into a module's components/ and import it from the module's index.ts ${LAYOUT}`);
}

const MODULE_TEXT: ClientModuleText = {
  noServer: `This app has no server, so a module has no server.ts, server/ or actions/: calls to the backend belong in the module's data/, through the client in src/backend/ ${LAYOUT}`,
  tsOnly: ["domain", "data"],
  noJsx: (folder) => `Keep ${folder}/ for TypeScript (.ts); React UI belongs in components/ ${LAYOUT}`,
  layout: LAYOUT,
};

const NAME_ADVICE = `Use kebab-case file and folder names in src/, e2e/, tooling/ and scripts/; [param] and (group) folders belong only in src/app/ ${LAYOUT}`;

const SHARED_TEXT: SharedFolderText = {
  shape: `Put shared code in src/shared/components/, lib/ or hooks/; generated primitives belong in src/shared/ui/ ${LAYOUT}`,
  name: NAME_ADVICE,
  nesting: `Keep src/shared/hooks/ flat; src/shared/components/ and src/shared/lib/ permit one area subfolder. Move feature code into src/modules/<module>/ ${LAYOUT}`,
  generic: (folder) => (folder === "lib" ? libGenericDenial("src/shared/lib/", ` ${LAYOUT}`) : generic("src/shared/components/")),
};

function checkPath(path: string): PathVerdict {
  const [top, area = "", ...inside] = path.split("/");
  const file = path.split("/").at(-1) ?? "";
  if (top !== "src" || file === ".gitkeep") return ok;
  if (inside.length === 0) {
    if (untested(area) === "main.tsx" || /\.(?:d\.ts|css)$/.test(area)) return ok;
    return deny("src-shape", `src/ takes main.tsx, vite-env.d.ts and CSS files at its top; ${WHERE}`);
  }
  if (area === "assets") return /\.[cm]?[jt]sx?$/.test(file) ? deny("src-shape", `src/assets/ holds images, fonts and CSS; ${WHERE}`) : ok;
  if (area === "app") return checkApp(inside);
  if (area === "modules") return checkClientModule(inside.slice(1), MODULE, MODULE_TEXT);
  // An integration test of the client is judged as the client's own name.
  if (area === "backend") return checkBackendFolder([...inside.slice(0, -1), file.replace(INTEGRATION_TEST, ".ts")], "src/backend/", LAYOUT);
  if (area === "shared") return checkSharedFolder(inside, SHARED_TEXT);
  return deny("src-shape", `src/ takes app/, modules/, backend/, shared/ and assets/: ${WHERE}`);
}

/** A single-page React app built with Vite: it runs wholly in the browser, and talks to a hosted backend through src/backend/ or to none. */
export const viteSpa: Shape = {
  ...PLAIN_SHAPE,
  name: "vite-spa",
  ciAdvice: `Fix application code where it belongs: ${WHERE}`,
  topEntries,
  topEntryPattern: TOP_PATTERN,
  topFolders,
  topAdvice: `Use an approved entry: application code belongs in src/, static files in public/, browser tests in e2e/, harness code in tooling/ and automation in scripts/ ${LAYOUT}`,
  jsAdvice: `Use TypeScript (.ts/.tsx); only a tool config that cannot be TypeScript may be JavaScript ${LAYOUT}`,
  nameAdvice: NAME_ADVICE,
  kebabFolders: ["src", "e2e"],
  isNameExempt(parts, index) {
    const part = parts[index] ?? "";
    if (parts[0] !== "src" || index === 0) return false;
    // Fonts and images keep the names they ship with.
    if (part === ".gitkeep" || parts[1] === "assets") return true;
    return parts[1] === "app" && index > 1 && index < parts.length - 1 && isRouteSegment(part);
  },
  jsExceptions: JS_TOOL_CONFIG_NAMES,
  checkHidden: onlyGitkeepHidden(["src"], () => `Keep visible source files in src/; only .gitkeep may be hidden ${LAYOUT}`),
  checkPath,
  vendored: ["src/shared/ui/", "src/shared/lib/utils.ts"],
  vendoredPattern: new RegExp(`^src/backend/[^/]+${GENERATED_TYPES.source}`),
  routeRoot: "src/app/",
  folderGuidance: (folder) =>
    `${sharedLibAdvice(folder, "src/shared/lib/") ?? "Use one area subfolder in a module's components/, domain/ or data/, or split a new src/modules/<module>/; code several modules use goes to src/shared/; keep hooks/ and src/backend/ flat"} ${LAYOUT}`,
  sameNameScope(path) {
    if (!path.startsWith("src/modules/") || TEST_FILE.test(path)) return undefined;
    const [module, ...inside] = path.slice("src/modules/".length).split("/");
    return inside.length === 0 || (inside.length === 1 && ["index.ts", "types.ts", "schemas.ts"].includes(inside[0] ?? "")) ? undefined : module;
  },
  content: viteContent,
  codeIndex: backendModulesIndex,
};
