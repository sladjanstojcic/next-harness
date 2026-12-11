import { checkTests, type TestsLayout } from "../e2e.ts";
import { checkModuleFiles, type ModuleLayout } from "../next-modules.ts";
import { JS_TOOL_CONFIG_NAMES, OWN_TOOL_CONFIGS as toolConfigs } from "../tool-config-names.ts";
import { checkLibArea, deny, KEBAB, onlyGitkeepHidden, PLAIN_SHAPE, untested, type ContentProfile, type PathVerdict, type Shape } from "../shape.ts";
import { pocketbaseModuleRules } from "./module-rules.ts";
import { POCKETBASE_LAYOUT as LAYOUT, pocketbaseSourceRules } from "./source-rules.ts";

const ok: PathVerdict = { ok: true };
const topFolders = ["pb_hooks", "pb_migrations", "shared", "types", "tests"];
const topEntries = [...topFolders, "tsconfig.json", "tsconfig.build.json", "package.json", "README.md", "AGENTS.md", "CLAUDE.md", ".gitignore", ...toolConfigs];

const ENTRY = /^[a-z0-9]+(?:-[a-z0-9]+)*\.pb\.ts$/;
const KEBAB_TS = /^[a-z0-9]+(?:-[a-z0-9]+)*\.ts$/;
const MIGRATION = /^\d+_[a-z0-9]+(?:[_-][a-z0-9]+)*\.ts$/;
/** The project's own declarations, and the vendored pocketbase*.d.ts whose stem may hold the release, as in pocketbase-0.40.5.d.ts. */
const DECLARATION = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\.d)?\.ts|pocketbase[a-z0-9.-]*\.d\.ts|[^/]+\.md)$/;

const ENTRY_ADVICE = `Only entry files, kebab-case <name>.pb.ts, sit directly in pb_hooks/; a feature's code belongs in pb_hooks/modules/<module>/ (handlers.ts, domain/, data/, exposed through index.ts), and a helper every module uses in pb_hooks/lib/ ${LAYOUT}.`;
const ENTRY_NAME_ADVICE = `Name entry files in kebab-case, as in pb_hooks/<name>.pb.ts ${LAYOUT}.`;
const HOOKS_SHAPE = `pb_hooks/ takes its entries, modules/<module>/ and lib/: a feature's code belongs in pb_hooks/modules/<module>/ (handlers.ts, domain/, data/, exposed through index.ts), and a helper every module uses in pb_hooks/lib/ ${LAYOUT}.`;
const TS_ONLY = `A module and lib/ hold the .ts files an entry requires; entries stay at the top of pb_hooks/, where PocketBase loads them ${LAYOUT}.`;
const TYPE_TEST = `Check types in the unit test beside the code, as in pb_hooks/modules/<module>/domain/<name>.test.ts: the build leaves out *.test.ts, while a type test would reach the hooks PocketBase loads ${LAYOUT}.`;
const NAME_ADVICE = `Use kebab-case names in pb_hooks/, as in pb_hooks/modules/renewals/handlers.ts ${LAYOUT}.`;
const MIGRATION_ADVICE = `Keep pb_migrations/ flat, with files named <digits>_<name>.ts in lower case, as in 1700000000_add-index.ts ${LAYOUT}.`;
const SHARED_NESTING_ADVICE = `Keep shared/ flat: shared/<name>.ts ${LAYOUT}.`;
const SHARED_NAME_ADVICE = `Use kebab-case .ts files in shared/, as in shared/listing-values.ts ${LAYOUT}.`;
const TYPES_NESTING_ADVICE = `Keep types/ flat: types/<name>.d.ts ${LAYOUT}.`;
const TYPES_NAME_ADVICE = `Use kebab-case .ts or .d.ts files in types/, beside the vendored pocketbase*.d.ts and any .md ${LAYOUT}.`;

const POCKETBASE_TESTS: TestsLayout = {
  layout: LAYOUT,
  topAdvice: `Put tests in a suite folder, as in tests/<suite>/<name>.test.ts; no file sits directly in tests/ ${LAYOUT}.`,
};

const MODULE: ModuleLayout = {
  areaFolders: ["domain", "data"],
  flatFolders: [],
  shapeAdvice: `Place module code in domain/ or data/; expose it through index.ts, beside handlers.ts, types.ts and schemas.ts ${LAYOUT}.`,
  nestingAdvice: `domain/ and data/ permit one area subfolder. Split a new pb_hooks/modules/<module>/ for more depth ${LAYOUT}.`,
  name: () => deny("file-name", NAME_ADVICE),
  generic: (folder) =>
    deny(
      "generic-folder",
      `Name the ${folder}/ subfolder after its area (e.g. pricing/, renewals/); code used across modules belongs in pb_hooks/lib/ ${LAYOUT}.`,
    ),
};

/** A folder of the older layout, pb_hooks/<area>/, is answered with the module it becomes. */
function areaGone(area: string): PathVerdict {
  const target = KEBAB.test(area) ? area : "<module>";
  return deny(
    "module-shape",
    `pb_hooks/${area}/ is gone: a feature's code belongs in pb_hooks/modules/${target}/ (handlers.ts, domain/, data/, exposed through index.ts), and a helper every module uses in pb_hooks/lib/ ${LAYOUT}.`,
  );
}

function checkLib(rest: readonly string[]): PathVerdict {
  if (rest.length > 2) return deny("nesting", `pb_hooks/lib/ permits one area subfolder; a feature belongs in pb_hooks/modules/<module>/ ${LAYOUT}.`);
  return rest.length === 2 ? checkLibArea(rest[0] ?? "", "pb_hooks/lib/", NAME_ADVICE, ` ${LAYOUT}.`) : { ok: true };
}

/** A module folder's files, relative to pb_hooks/modules/: handlers.ts beside the entry files, then domain/ and data/. */
function checkModule([name = "", ...files]: readonly string[]): PathVerdict {
  const file = untested(files.at(-1) ?? "");
  if (files.length === 0) return deny("module-shape", HOOKS_SHAPE);
  if (!KEBAB.test(name)) return MODULE.name();
  if (files.length === 1 && file === "handlers.ts") return ok;
  if (files.length === 1 && file === "server.ts") return deny("module-shape", MODULE.shapeAdvice);
  return checkModuleFiles(files, MODULE);
}

/** A .gitkeep keeps a folder the layout takes, so it is judged as a file in that folder would be: handlers.ts at a module's root. */
function keptFolder(first: string, folders: readonly string[]): PathVerdict {
  if (first === "lib") return checkLib([...folders, "keep.ts"]);
  if (folders.length === 0) return ok;
  return checkModule([...folders, folders.length === 1 ? "handlers.ts" : "keep.ts"]);
}

function checkHooks(inside: readonly string[]): PathVerdict {
  const [first = "", ...rest] = inside;
  const file = inside.at(-1) ?? "";
  if (rest.length === 0) {
    if (first === ".gitkeep" || ENTRY.test(first)) return ok;
    return first.endsWith(".pb.ts") ? deny("file-name", ENTRY_NAME_ADVICE) : deny("module-shape", ENTRY_ADVICE);
  }
  if (first !== "modules" && first !== "lib") return areaGone(first);
  if (file === ".gitkeep") return keptFolder(first, rest.slice(0, -1));
  if (file.endsWith(".pb.ts") || !file.endsWith(".ts")) return deny("module-shape", TS_ONLY);
  if (file.endsWith(".test-d.ts")) return deny("file-name", TYPE_TEST);
  if (!KEBAB_TS.test(untested(file))) return deny("file-name", NAME_ADVICE);
  return first === "lib" ? checkLib(rest) : checkModule(rest);
}

/** One flat folder whose files match `name`. */
function flat(inside: readonly string[], name: RegExp, nesting: PathVerdict, misnamed: PathVerdict): PathVerdict {
  const [file = "", ...deeper] = inside;
  if (deeper.length > 0) return nesting;
  return file === ".gitkeep" || name.test(file) ? ok : misnamed;
}

function checkPath(path: string): PathVerdict {
  const [top = "", ...inside] = path.split("/");
  if (inside.length === 0) return ok;
  switch (top) {
    case "pb_hooks":
      return checkHooks(inside);
    case "pb_migrations":
      return flat(inside, MIGRATION, deny("module-shape", MIGRATION_ADVICE), deny("module-shape", MIGRATION_ADVICE));
    case "shared":
      return flat(inside, KEBAB_TS, deny("nesting", SHARED_NESTING_ADVICE), deny("file-name", SHARED_NAME_ADVICE));
    case "types":
      return flat(inside, DECLARATION, deny("nesting", TYPES_NESTING_ADVICE), deny("file-name", TYPES_NAME_ADVICE));
    case "tests":
      return checkTests(inside, POCKETBASE_TESTS);
    default:
      return ok;
  }
}

/** The paths the ESLint preset check probes, `{name}` standing for a fresh token: an entry, module and lib code, a migration, a shared value, a test. */
export const POCKETBASE_PROBES: readonly string[] = [
  "pb_hooks/{name}.pb.ts",
  "pb_hooks/modules/{name}/index.ts",
  "pb_hooks/modules/{name}/handlers.ts",
  "pb_hooks/modules/{name}/domain/{name}.ts",
  "pb_hooks/modules/{name}/domain/{name}.test.ts",
  "pb_hooks/modules/{name}/data/{name}/{name}.ts",
  "pb_hooks/lib/{name}.ts",
  "pb_hooks/lib/{name}/{name}.ts",
  "pb_migrations/1_{name}.ts",
  "shared/{name}.ts",
  "tests/{name}/{name}.test.ts",
];

const NONE = "";
const pocketbaseContent: ContentProfile = {
  actionBuilders: [],
  aliases: {},
  integrationTests: /^tests\//,
  inlineDisable: `Remove the {directive} comment and fix the code it silences; hook code may not turn off lint rules or type checks ${LAYOUT}.`,
  domainFile: /^pb_hooks\/modules\/[^/]+\/domain\/.+\.ts$/,
  sourceRules: (path, source, ts) => [...pocketbaseSourceRules(path, source, ts), ...pocketbaseModuleRules(path, source, ts)],
  messages: {
    serverOnly: NONE,
    useServer: NONE,
    useClient: NONE,
    clientImportsServer: NONE,
    indexExports: NONE,
    thinPage: NONE,
    domainTest: `Put the domain rule's test beside it at {test} ${LAYOUT}.`,
    envAccess: NONE,
    errorText: NONE,
  },
};

/** A PocketBase backend beside the app: hooks the VM loads, migrations, values the app shares, and tests against a running server. */
export const pocketbase: Shape = {
  ...PLAIN_SHAPE,
  name: "pocketbase",
  topEntries,
  topEntryPattern: /^README(?:-[a-z0-9-]+)?\.md$/,
  topFolders,
  jsExceptions: JS_TOOL_CONFIG_NAMES.filter((name) => toolConfigs.includes(name)),
  checkHidden: onlyGitkeepHidden(topFolders, (top) => `Keep visible files in ${top}/; only .gitkeep may be hidden ${LAYOUT}.`),
  checkPath,
  vendoredPattern: /^types\/pocketbase[^/]*\.d\.ts$/,
  vendoredAdvice: "copy pb_data/types.d.ts, which PocketBase writes at its first serve, to <file>; keep your own declarations in another file in types/",
  unlimitedFolders: ["pb_migrations"],
  folderGuidance: () =>
    `Group a feature's code in pb_hooks/modules/<module>/, and split a module that has grown past the limit into a second one in pb_hooks/modules/; hook code every module uses belongs in pb_hooks/lib/, as in pb_hooks/lib/lookups/, and shared/ takes only plain values and types, with no PocketBase global ${LAYOUT}.`,
  content: pocketbaseContent,
  codeIndex: () => [],
};
