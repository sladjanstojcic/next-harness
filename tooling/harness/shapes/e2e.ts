import { JS_TOOL_CONFIG_NAMES, OWN_TOOL_CONFIGS } from "./tool-config-names.ts";
import { deny, GENERIC_FOLDERS, KEBAB, onlyGitkeepHidden, PLAIN_SHAPE, type ContentProfile, type PathVerdict, type Shape } from "./shape.ts";

const LAYOUT = "(e2e layout)";
const ok: PathVerdict = { ok: true };
/** A suite folder and two levels of area folders inside it: tests/<suite>/<area>/<area>/. */
const MAX_FOLDERS = 3;
const topEntries = ["tests", "package.json", "playwright.config.ts", "tsconfig.json", "AGENTS.md", "CLAUDE.md", ".gitignore", ...OWN_TOOL_CONFIGS];

const TOP_ADVICE = `An e2e workspace takes package.json, playwright.config.ts, tsconfig.json and tests/ at its top; put test code in tests/<suite>/ ${LAYOUT}.`;
/** A kebab-case stem and at most one role, such as spec, setup or po. */
const TS_FILE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z]+)?\.ts$/;

/** How a shape words its tests/ folder, and which files may sit directly in it: none when `topFiles` is absent. */
export interface TestsLayout {
  layout: string;
  topFiles?: RegExp;
  topAdvice: string;
}

const E2E_TESTS: TestsLayout = {
  layout: LAYOUT,
  topFiles: /\.(?:spec|setup|fixture)\.ts$/,
  topAdvice: `Only <name>.spec.ts, <name>.setup.ts and <name>.fixture.ts sit directly in tests/; put page objects and helpers in tests/<suite>/ ${LAYOUT}.`,
};

/** A tests/ folder, relative to it: suite folders with at most two levels of area folders, kebab-case names with one optional role. */
export function checkTests(parts: readonly string[], { layout, topFiles, topAdvice }: TestsLayout): PathVerdict {
  const name = parts.at(-1) ?? "";
  const folders = parts.slice(0, -1);
  const nameAdvice = `Use kebab-case names in tests/, with one optional role before the extension, as in <name>.spec.ts or <name>.po.ts ${layout}.`;
  if (name === ".gitkeep") return ok;
  if (folders.length === 0 && topFiles === undefined) return deny("module-shape", topAdvice);
  if (folders.length > MAX_FOLDERS) {
    return deny("nesting", `Keep tests/ to a suite folder with at most two levels of area folders, as in tests/<suite>/<area>/<area>/ ${layout}.`);
  }
  if (folders.some((folder) => GENERIC_FOLDERS.includes(folder))) {
    return deny("generic-folder", `Name the tests/ subfolder after what it tests or holds (e.g. checkout/, world/, page-objects/) ${layout}.`);
  }
  if (folders.some((folder) => !KEBAB.test(folder))) return deny("file-name", nameAdvice);
  // Data a test reads, such as an image to upload, keeps its own extension; its name follows the same case.
  if (!name.endsWith(".ts")) return KEBAB.test(name.split(".")[0] ?? "") ? ok : deny("file-name", nameAdvice);
  if (!TS_FILE.test(name)) return deny("file-name", nameAdvice);
  return folders.length > 0 || (topFiles?.test(name) ?? false) ? ok : deny("module-shape", topAdvice);
}

function checkPath(path: string): PathVerdict {
  const [top = "", ...inside] = path.split("/");
  return top === "tests" && inside.length > 0 ? checkTests(inside, E2E_TESTS) : ok;
}

/** The paths the ESLint preset check probes, `{name}` standing for a fresh token: a spec, a setup file, a page object. */
export const E2E_PROBES: readonly string[] = ["tests/{name}.spec.ts", "tests/{name}/{name}.setup.ts", "tests/{name}/{name}.po.ts"];

const NONE = "";
const e2eContent: ContentProfile = {
  actionBuilders: [],
  aliases: {},
  inlineDisable: `Remove the {directive} comment and fix the code it silences; test code may not turn off lint rules or type checks ${LAYOUT}.`,
  messages: {
    serverOnly: NONE,
    useServer: NONE,
    useClient: NONE,
    clientImportsServer: NONE,
    indexExports: NONE,
    thinPage: NONE,
    domainTest: NONE,
    envAccess: NONE,
    errorText: NONE,
  },
};

/** A folder of Playwright tests beside the apps of a monorepo, such as apps/e2e: browser tests and tests through the real API. */
export const e2e: Shape = {
  ...PLAIN_SHAPE,
  name: "e2e",
  ciAdvice: `Fix test code in tests/<suite>/ ${LAYOUT}.`,
  topEntries,
  // The committed and local .env files; the env guard decides which of them an agent may write.
  topEntryPattern: /^(?:README(?:-[a-z0-9-]+)?\.md|\.env(?:\.[a-z]+){0,2})$/,
  topFolders: ["tests"],
  jsExceptions: JS_TOOL_CONFIG_NAMES.filter((name) => OWN_TOOL_CONFIGS.includes(name)),
  topAdvice: TOP_ADVICE,
  checkHidden: onlyGitkeepHidden(["tests"], () => `Keep visible test files in tests/; only .gitkeep may be hidden ${LAYOUT}.`),
  checkPath,
  folderGuidance: () =>
    `Group the files in a folder named after what they test, or split the suite in two; helpers several suites use get a suite folder of their own, such as tests/page-objects/ ${LAYOUT}.`,
  content: e2eContent,
  codeIndex: () => [],
};
