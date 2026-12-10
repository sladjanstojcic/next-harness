import { NODE_CONFIGS } from "../node/node-service.ts";
import { codeIndexBuilder, deny, GENERIC_FOLDERS, onlyGitkeepHidden, PLAIN_SHAPE, TEST_FILE, type PathVerdict, type Shape } from "../shape.ts";
import { ALL_TOOL_CONFIG_NAMES, JS_TOOL_CONFIG_NAMES } from "../tool-config-names.ts";
import { clientServerContent } from "./content.ts";
import { CLIENT_SERVER_LAYOUT as LAYOUT } from "./source-rules.ts";

const ok: PathVerdict = { ok: true };
const FOLDERS = ["bin", "src", "test"];
const SIDES = ["client", "server"];
const topEntries = [
  ...FOLDERS,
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

const WHERE = `each program's entry belongs in bin/, the command's code in src/client/, the service's code in src/server/, pure code both use in src/shared/ and tests in test/ ${LAYOUT}`;
const TEST_TOP = `Put only <name>.test.ts files at the top of test/; code the tests share belongs in test/support/ ${LAYOUT}`;

/** One source path per folder the shape allows code in; `{name}` takes a fresh token on each use. */
export const CLIENT_SERVER_PROBES: readonly string[] = [
  "bin/{name}.ts",
  ...SIDES.flatMap((side) => [`src/${side}/{name}.ts`, `src/${side}/{name}/{name}.ts`]),
  "src/shared/{name}.ts",
  "test/{name}.test.ts",
  "test/{name}.int.test.ts",
  "test/support/{name}.ts",
];

function checkTest(inside: readonly string[]): PathVerdict {
  const [first = ""] = inside;
  if (inside.length === 1) return TEST_FILE.test(first) ? ok : deny("test-place", TEST_TOP);
  if (inside.length === 2 && first === "support") {
    return TEST_FILE.test(inside[1] ?? "")
      ? deny("test-place", `Put the test at the top of test/ as <name>.test.ts; test/support/ holds the code tests share ${LAYOUT}`)
      : ok;
  }
  return deny("nesting", `Keep test/ flat: <name>.test.ts files at its top, and the code they share flat in test/support/ ${LAYOUT}`);
}

function checkSide(side: string, inside: readonly string[]): PathVerdict {
  if (side === "shared") {
    return inside.length === 1 ? ok : deny("nesting", `Keep src/shared/ flat; code one side uses belongs in that side's folder ${LAYOUT}`);
  }
  if (inside.length > 2) return deny("nesting", `src/${side}/ permits one area subfolder; keep the code of an area together there ${LAYOUT}`);
  if (inside.length === 2 && GENERIC_FOLDERS.includes(inside[0] ?? "")) {
    return deny(
      "generic-folder",
      `Name the src/${side}/ subfolder after its area (e.g. setup/, listeners/); code both sides use belongs in src/shared/ ${LAYOUT}`,
    );
  }
  return ok;
}

function checkSource(path: string): PathVerdict {
  const parts = path.split("/");
  const [top = "", ...inside] = parts;
  const file = parts.at(-1) ?? "";
  if (file === ".gitkeep" || !FOLDERS.includes(top)) return ok;
  if (top === "test") return checkTest(inside);
  if (TEST_FILE.test(file)) {
    return deny("test-place", `Put the test in test/ as <name>.test.ts: bin/ and src/ are delivered as they are, so they hold no tests ${LAYOUT}`);
  }
  if (top === "bin") return inside.length === 1 ? ok : deny("nesting", `Keep bin/ flat, one entry per program; ${WHERE}`);
  const [side = "", ...rest] = inside;
  if (rest.length === 0 || ![...SIDES, "shared"].includes(side)) return deny("src-shape", `src/ takes client/, server/ and shared/ only: ${WHERE}`);
  return checkSide(side, rest);
}

/** The folder rules first, so a test or a stray file is sent to its place; then a .tsx file anywhere else. */
function checkPath(path: string): PathVerdict {
  const verdict = checkSource(path);
  if (!verdict.ok || !path.endsWith(".tsx")) return verdict;
  return deny("file-name", `Neither program renders UI: use .ts files; ${WHERE}`);
}

/** The files of src/shared/ with their exports, then the entries in bin/. */
function clientServerIndex(workspaceDir: string): string[] {
  const { lines, section, sources } = codeIndexBuilder(workspaceDir);
  for (const folder of ["src/shared", "bin"]) section(folder, folder, sources(folder));
  return lines;
}

/** One package with two Node programs that run their TypeScript source: a command for the user's computer and a service for a server. */
export const nodeClientServer: Shape = {
  ...PLAIN_SHAPE,
  name: "node-client-server",
  ciAdvice: `Fix the code where it belongs: ${WHERE}`,
  topEntries,
  topEntryPattern: NODE_CONFIGS,
  topFolders: FOLDERS,
  topAdvice: `Use an approved entry: code belongs in bin/, src/ and test/; the top takes package.json, the tsconfig files and the tool configs ${LAYOUT}`,
  jsAdvice: `Use TypeScript (.ts); only a tool config that cannot be TypeScript may be JavaScript ${LAYOUT}`,
  nameAdvice: `Use kebab-case file and folder names in bin/, src/ and test/ ${LAYOUT}`,
  kebabFolders: FOLDERS,
  isNameExempt: (parts, index) => parts[index] === ".gitkeep",
  jsExceptions: JS_TOOL_CONFIG_NAMES,
  checkHidden: onlyGitkeepHidden(FOLDERS, () => `Keep visible files in bin/, src/ and test/; only .gitkeep may be hidden ${LAYOUT}`),
  checkPath,
  folderGuidance: () =>
    `Use one area subfolder in src/client/ or src/server/; code both sides use goes to src/shared/; keep bin/, src/shared/ and test/support/ flat ${LAYOUT}`,
  content: clientServerContent,
  codeIndex: clientServerIndex,
};
