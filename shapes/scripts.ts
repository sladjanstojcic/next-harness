import { JS_TOOL_CONFIG_NAMES, OWN_TOOL_CONFIGS, TOOL_CONFIG_NAMES } from "./tool-config-names.ts";
import { onlyGitkeepHidden, PLAIN_SHAPE, type ContentProfile, type Shape } from "./shape.ts";

const LAYOUT = "(scripts layout)";
const topEntries = ["package.json", "tsconfig.json", "AGENTS.md", "CLAUDE.md", ".gitignore", ...TOOL_CONFIG_NAMES.vitest, ...OWN_TOOL_CONFIGS];

/** The paths the ESLint preset check probes, `{name}` standing for a fresh token: a script and its test. */
export const SCRIPTS_PROBES: readonly string[] = ["{name}.ts", "{name}.test.ts"];

const NONE = "";
const scriptsContent: ContentProfile = {
  actionBuilders: [],
  aliases: {},
  inlineDisable: `Remove the {directive} comment and fix the code it silences; a script may not turn off lint rules or type checks ${LAYOUT}.`,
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

/** A monorepo's automation, such as the root scripts/: no workspace's tools reach that folder, so it runs its own. */
export const scripts: Shape = {
  ...PLAIN_SHAPE,
  name: "scripts",
  ciAdvice: `Fix the script, or its test beside it ${LAYOUT}.`,
  topEntries,
  // A kebab-case file directly in the folder: a script in any language, or a test, type test or fixture beside one.
  topEntryPattern: /^(?:README(?:-[a-z0-9-]+)?\.md|[a-z0-9]+(?:-[a-z0-9]+)*(?:\.(?:test|test-d|fixture))?\.[a-z0-9]+)$/,
  topFolders: [],
  // A flat folder cannot be split into area folders, so it has no size limit, as a folder of migrations has none.
  unlimitedFolders: [""],
  jsExceptions: JS_TOOL_CONFIG_NAMES.filter((name) => OWN_TOOL_CONFIGS.includes(name)),
  topAdvice: `A scripts workspace is flat: put a script directly in it under a kebab-case name, as <name>.ts with <name>.test.ts beside it; its top also takes package.json, tsconfig.json and its tool configs ${LAYOUT}.`,
  checkHidden: onlyGitkeepHidden([], () => NONE),
  checkPath: () => ({ ok: true }),
  folderGuidance: () => `Move a script that serves one workspace into that workspace's own code ${LAYOUT}.`,
  content: scriptsContent,
  codeIndex: () => [],
};
