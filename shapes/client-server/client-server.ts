import { join } from "node:path";
import { checkModuleFiles, type ModuleLayout } from "../next-modules.ts";
import { NODE_CONFIGS } from "../node/node-service.ts";
import {
  codeIndexBuilder,
  deny,
  GENERIC_FOLDERS,
  KEBAB,
  onlyGitkeepHidden,
  PLAIN_SHAPE,
  sortedEntries,
  TEST_FILE,
  type PathVerdict,
  type Shape,
} from "../shape.ts";
import { ALL_TOOL_CONFIG_NAMES, INTEGRATION_TEST, JS_TOOL_CONFIG_NAMES, OWN_VITEST_CONFIG } from "../tool-config-names.ts";
import { clientServerContent } from "./content.ts";
import { CLIENT_SERVER_LAYOUT as LAYOUT } from "./source-rules.ts";

const ok: PathVerdict = { ok: true };
const FOLDERS = ["src"];
const SIDES = ["client", "server"] as const;
type Side = (typeof SIDES)[number];
/** bin/ and test/ are gone; they stay top entries only so an older project's path there is answered with the new place. */
const OLD_BIN = "bin";
const OLD_TEST = "test";
const topEntries = [
  ...FOLDERS,
  OLD_BIN,
  OLD_TEST,
  "package.json",
  "pnpm-lock.yaml",
  ...ALL_TOOL_CONFIG_NAMES,
  ".dependency-cruiser.json",
  ".jscpd.json",
  ".prettierignore",
  "README.md",
  ".gitignore",
  ".gitattributes",
  "AGENTS.md",
  "CLAUDE.md",
];

const WHERE = `each program's entry belongs at the top of its side, the command's code in src/client/, the service's code in src/server/, the contract both use in src/shared/, and each test beside its source ${LAYOUT}`;
const BIN_GONE = `bin/ is gone: each program's entry belongs at the top of its side, src/client/<program>.ts or src/server/<program>.ts, and package.json bin names it there ${LAYOUT}`;

/** Each side's words: what its modules hold, the one file beside index.ts, and what app/ holds. */
const SIDE_TEXT: Record<Side, { feature: string; own: string; other: string; app: string; denyOther: string }> = {
  client: {
    feature: "a feature and its commands",
    own: "commands.ts",
    other: "handlers.ts",
    app: "the reading of arguments",
    denyOther: `A command module has no handlers.ts: the service's handlers belong in src/server/modules/<module>/handlers.ts ${LAYOUT}`,
  },
  server: {
    feature: "a feature and its request handlers",
    own: "handlers.ts",
    other: "commands.ts",
    app: "the listeners and the registration of handlers",
    denyOther: `A service module has no commands.ts: the command's code belongs in src/client/modules/<module>/commands.ts ${LAYOUT}`,
  },
};

const sideShape = (side: Side): string => {
  const { feature, own, app } = SIDE_TEXT[side];
  return `src/${side}/ takes its entries, app/, modules/<module>/ and lib/: ${feature} belong in src/${side}/modules/<module>/ (${own}, domain/, data/), ${app} in src/${side}/app/, and helpers every module uses in src/${side}/lib/ ${LAYOUT}`;
};

const generic = (folder: string, shared: string): PathVerdict =>
  deny("generic-folder", `Name the ${folder} subfolder after its area (e.g. setup/, listeners/); code used across areas belongs in ${shared} ${LAYOUT}`);

/** A module of either side is a node-service module: its own file beside index.ts, and domain/ and data/ with one area subfolder. */
const moduleLayout = (side: Side): ModuleLayout => ({
  areaFolders: ["domain", "data"],
  shapeAdvice: `Place module code in domain/ or data/; expose it through index.ts, beside ${SIDE_TEXT[side].own}, types.ts and schemas.ts ${LAYOUT}`,
  nestingAdvice: `domain/ and data/ permit one area subfolder. Split a new src/${side}/modules/<module>/ for more depth ${LAYOUT}`,
  name: kebab,
  generic: (folder) => generic(`${folder}/`, `src/${side}/lib/`),
});
const kebab = (): PathVerdict => deny("file-name", `Use kebab-case file and folder names in src/ ${LAYOUT}`);
const tsOnly = (folder: string): PathVerdict =>
  deny("file-name", `Keep ${folder} for pure TypeScript (.ts); a data file belongs in a module's data/ ${LAYOUT}`);
const INTEGRATION_PLACE = `Put a test that starts a program or opens a socket beside the data/ or app/ file it tests, or beside the program's entry at the top of its side, as <name>.int.test.ts ${LAYOUT}`;

/** A file in the retired test/ goes beside its source as the same kind of test code. */
function testGone(path: string): string {
  if (INTEGRATION_TEST.test(path)) return INTEGRATION_PLACE;
  if (path.endsWith(".test-d.ts")) return `Put the type test beside its source as <name>.test-d.ts ${LAYOUT}`;
  return `Put the test beside its source as <name>.test.ts, and a stand-in tests share beside the code it stands in for as <name>.fixture.ts ${LAYOUT}`;
}

/** bin/ and test/ answer from checkHidden too, which runs before the extension check, so each file there gets only its new place. */
function retired(path: string): PathVerdict | undefined {
  const top = path.split("/")[0];
  if (top === OLD_BIN) return deny("src-shape", BIN_GONE);
  return top === OLD_TEST ? deny("test-place", testGone(path)) : undefined;
}
/** An integration test sits beside a program's entry, or in app/ or a module's data/ of its side. */
const INTEGRATION_FOLDER = /^src\/(?:client|server)\/(?:[^/]+$|app\/|modules\/[^/]+\/data\/)/;
/** A test, a type test or a fixture stands for the source file it sits beside. */
const untested = (path: string): string => path.replace(/(?:\.int)?\.(?:test(?:-d)?|fixture)(\.tsx?)$/, "$1");

/** A fixture is test code: the public entry never re-exports it, or not-to-test reports the entry. */
const FIXTURE_PLACE = `Put the fixture beside the source it stands in for, in the module's domain/ or data/, as <name>.fixture.ts; tests import it directly and index.ts never exports it ${LAYOUT}`;

/** Test code takes its source's verdict; only the moved file's name, after "no " or a folder, takes its suffix, so entries such as index.ts stay literal. */
function asTestCode(verdict: PathVerdict, file: string): PathVerdict {
  if (verdict.ok) return verdict;
  if (file.endsWith(".fixture.ts") && verdict.reason.includes("expose it through index.ts")) return deny(verdict.rule, FIXTURE_PLACE);
  const source = new RegExp(`(?<=no |/)${untested(file).replaceAll(".", "\\.")}(?![\\w.-])`, "g");
  return deny(verdict.rule, verdict.reason.replace(source, file));
}

/** One source path per folder the shape allows code in; `{name}` takes a fresh token on each use. */
export const CLIENT_SERVER_PROBES: readonly string[] = [
  ...SIDES.flatMap((side) => [
    `src/${side}/{name}.ts`,
    ...["app/{name}.ts", "app/{name}/{name}.ts", "lib/{name}.ts", "lib/{name}/{name}.ts"].map((file) => `src/${side}/${file}`),
    ...[
      "index.ts",
      SIDE_TEXT[side].own,
      "types.ts",
      "schemas.ts",
      "domain/{name}.ts",
      "domain/{name}/{name}.ts",
      "data/{name}.ts",
      "data/{name}/{name}.ts",
      "domain/{name}.test.ts",
      "data/{name}.int.test.ts",
      "data/{name}.fixture.ts",
    ].map((file) => `src/${side}/modules/{name}/${file}`),
    `src/${side}/{name}.int.test.ts`,
  ]),
  "src/shared/{name}.ts",
  "src/shared/{name}/{name}.ts",
];

/** One level of area folders, as in src/shared/, app/ and lib/. */
function checkArea(folder: string, inside: readonly string[], shared: string): PathVerdict {
  if (inside.length > 2) return deny("nesting", `${folder} permits one area subfolder; split a second area for more depth ${LAYOUT}`);
  if (inside.length === 2 && !KEBAB.test(inside[0] ?? "")) return kebab();
  return inside.length === 2 && GENERIC_FOLDERS.includes(inside[0] ?? "") ? generic(folder, shared) : ok;
}

function checkSide(side: Side, inside: readonly string[]): PathVerdict {
  const [folder = "", ...rest] = inside;
  const file = inside.at(-1) ?? "";
  if (rest.length === 0) return /\.tsx?$/.test(file) ? ok : deny("src-shape", sideShape(side));
  if (folder === "app" || folder === "lib") return checkArea(`src/${side}/${folder}/`, rest, `src/${side}/lib/${folder === "lib" ? " itself" : ""}`);
  if (folder !== "modules" || rest.length === 1) return deny("src-shape", sideShape(side));
  const [module = "", ...files] = rest;
  if (!KEBAB.test(module)) return kebab();
  if (files[0] === "domain" && !file.endsWith(".ts")) return tsOnly("domain/");
  const { own, other, denyOther } = SIDE_TEXT[side];
  if (files.length === 1 && file === own) return ok;
  if (files.length === 1 && file === other) return deny("module-shape", denyOther);
  if (files.length === 1 && file === "server.ts") return deny("module-shape", moduleLayout(side).shapeAdvice);
  return checkModuleFiles(files, moduleLayout(side));
}

function checkSource(path: string): PathVerdict {
  const parts = path.split("/");
  const [top = "", ...inside] = parts;
  const file = parts.at(-1) ?? "";
  const old = retired(path);
  if (old !== undefined) return old;
  if (file === ".gitkeep" || !FOLDERS.includes(top)) return ok;
  if (INTEGRATION_TEST.test(file) && !INTEGRATION_FOLDER.test(path)) return deny("test-place", INTEGRATION_PLACE);
  if (TEST_FILE.test(file)) return asTestCode(checkSource(untested(path)), file);
  const [side = "", ...rest] = inside;
  if (side === "shared" && rest.length > 0) return file.endsWith(".ts") ? checkArea("src/shared/", rest, "src/shared/ itself") : tsOnly("src/shared/");
  if (rest.length === 0 || (side !== "client" && side !== "server")) return deny("src-shape", `src/ takes client/, server/ and shared/ only: ${WHERE}`);
  return checkSide(side, rest);
}

const hiddenInSrc = onlyGitkeepHidden(FOLDERS, () => `Keep visible files in src/; only .gitkeep may be hidden ${LAYOUT}`);

/** The folder rules first, so a test or a stray file is sent to its place; then a .tsx file anywhere else. */
function checkPath(path: string): PathVerdict {
  const verdict = checkSource(path);
  if (!verdict.ok || !path.endsWith(".tsx")) return verdict;
  return deny("file-name", `Neither program renders UI: use .ts files; ${WHERE}`);
}

/** The files of src/shared/ and its area folders with their exports, each module's index.ts, then each side's entries. */
function clientServerIndex(workspaceDir: string): string[] {
  const { lines, section, sources } = codeIndexBuilder(workspaceDir);
  const folders = (folder: string): string[] =>
    sortedEntries(join(workspaceDir, folder))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  section("src/shared", "src/shared", [
    ...sources("src/shared"),
    ...folders("src/shared").flatMap((area) => sources(`src/shared/${area}`).map((file) => `${area}/${file}`)),
  ]);
  for (const side of ["client", "server"])
    for (const feature of folders(`src/${side}/modules`)) section(`${side} ${feature}`, `src/${side}/modules/${feature}`, ["index.ts"]);
  for (const folder of ["src/client", "src/server"]) section(folder, folder, sources(folder));
  return lines;
}

/** One package with two Node programs that run their TypeScript source: a command for the user's computer and a service for a server. */
export const nodeClientServer: Shape = {
  ...PLAIN_SHAPE,
  name: "node-client-server",
  sharedCode(path) {
    const side = /^src\/(client|server)\//.exec(path)?.[1];
    return side === undefined ? "src/shared/" : `src/${side}/lib/, or src/shared/ when both sides need it`;
  },
  ciAdvice: `Fix the code where it belongs: ${WHERE}`,
  topEntries,
  topEntryPattern: new RegExp(`${NODE_CONFIGS.source}|${OWN_VITEST_CONFIG.source}`),
  topFolders: [...FOLDERS, OLD_BIN, OLD_TEST],
  unlimitedFolders: [OLD_TEST],
  topAdvice: `Use an approved entry: code and its tests belong in src/; the top takes package.json, the tsconfig files and the tool configs ${LAYOUT}`,
  jsAdvice: `Use TypeScript (.ts); only a tool config that cannot be TypeScript may be JavaScript ${LAYOUT}`,
  nameAdvice: `Use kebab-case file and folder names in src/ ${LAYOUT}`,
  kebabFolders: FOLDERS,
  isNameExempt: (parts, index) => parts[index] === ".gitkeep",
  jsExceptions: JS_TOOL_CONFIG_NAMES,
  checkHidden: (path) => retired(path) ?? hiddenInSrc(path),
  checkPath,
  folderGuidance(folder) {
    const side = /(?:^|\/)src\/(client|server)\//.exec(`${folder}/`)?.[1];
    const lib = side === undefined ? "that side's lib/" : `src/${side}/lib/`;
    const sharing = `code several modules of one side use goes to ${lib}, and the contract both sides use to src/shared/`;
    const area = /\/modules\/[^/]+\/(domain|data)\/[^/]+$/.exec(folder)?.[1];
    if (side !== undefined && area !== undefined)
      return `An area permits no subfolder: move part of it into a second area beside it in ${area}/, or split a new src/${side}/modules/<module>/; ${sharing} ${LAYOUT}`;
    if (side !== undefined && /\/modules\/[^/]+\/(?:domain|data)$/.test(folder))
      return `Use one area subfolder, or split a new src/${side}/modules/<module>/; ${sharing} ${LAYOUT}`;
    if (side !== undefined && /\/(?:app|lib)(?:\/[^/]+)?$/.test(folder)) return `Move feature code into src/${side}/modules/<module>/; ${sharing} ${LAYOUT}`;
    if (side !== undefined && /(?:^|\/)src\/(?:client|server)$/.test(folder))
      return `src/${side}/ holds only the entries: move start-up code into src/${side}/app/ and a feature into src/${side}/modules/<module>/; ${sharing} ${LAYOUT}`;
    if (/(?:^|\/)src\/shared\/[^/]+$/.test(folder))
      return `An area permits no subfolder: move part of it into a second area beside it in src/shared/, and code one side alone uses into that side's folder ${LAYOUT}`;
    return `Use one area subfolder, or split a new src/client/modules/<module>/ or src/server/modules/<module>/; ${sharing} ${LAYOUT}`;
  },
  content: clientServerContent,
  codeIndex: clientServerIndex,
};
