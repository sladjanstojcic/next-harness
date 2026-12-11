/** The harness rule options the preset sets and the presence check compares; no ESLint import, so the gates can read them. */
import fs from "node:fs";
import { builtinModules, createRequire } from "node:module";
import path from "node:path";
import { MAX_COMPLEXITY, MAX_DEPTH, MAX_FILE_LINES, MAX_FUNCTION_LINES, MAX_PARAMS } from "../shapes/limits.ts";
import type { ElectronAliases } from "./electron-aliases.ts";

export type { ElectronAliases };
import { electronBoundaryBlocks } from "./eslint-boundaries/electron.ts";
import { viteBoundaryBlocks } from "./eslint-boundaries/vite.ts";
import { ADAPTER_GLOBS, ADAPTERS, CONSOLE, hasLog, UI, withAdapters, withUi, type PresetLayout } from "./eslint-layouts.ts";
import { nodeBoundaryBlocks } from "./eslint-boundaries/node.ts";
import { clientServerBoundaryBlocks } from "./eslint-boundaries/client-server.ts";

export type { PresetLayout };

/** Test code has no adapter folder: a page object is code, so no file is exempt from the cast rules. */
const NO_ADAPTER = "test code has no adapter folder for such a cast (e2e layout)";
/** Where an unavoidable cast belongs, or what to do instead in a layout without an adapter folder. */
const castAdviceIn = (layout: PresetLayout, adapter: (folder: string) => string): string => {
  if (withAdapters(layout)) return adapter(ADAPTERS[layout]);
  return layout === "e2e" ? `${NO_ADAPTER}.` : "narrow the value with a type guard or a parser (client-server layout)";
};
/** no-console has one fixed message, so in an Electron app the same ban is a rule that says where logging belongs. */
const ELECTRON_CONSOLE = {
  object: "console",
  message: "Log through src/main/lib/log.ts, the one place console is allowed (Electron layout).",
};

const namedExports = {
  selector: "ExportAllDeclaration",
  message: "List named exports in index.ts or server.ts; place implementations in the module's components/, domain/ or server/.",
};

const neverCastIn = (layout: PresetLayout) => ({
  selector: "TSAsExpression > TSNeverKeyword.typeAnnotation",
  message: `Fix the type instead of casting to never; ${castAdviceIn(layout, (folder) => `an unavoidable adapter cast belongs in ${folder}.`)}`,
});
const computedImport = {
  selector: "ImportExpression[source.type!='Literal']",
  message: "Import with a literal path so dependency-cruiser sees the module; choose between modules with a static map of imports.",
};
const requireCall = {
  selector: "CallExpression[callee.name='require']",
  message: "Use import; require() hides the dependency from the import boundaries.",
};
const doubleCastIn = (layout: PresetLayout) => ({
  selector: "TSAsExpression > TSAsExpression",
  message: `Validate unknown data before using it; ${castAdviceIn(layout, (folder) => `unavoidable adapter casts belong in ${folder}.`)}`,
});
/** Whether a workspace is set up for shadcn: `components.json` at its top. The preset, its check and the code index all ask here. */
export const usesShadcn = (workspaceDir: string): boolean => fs.existsSync(path.join(workspaceDir, "components.json"));

/** The raw elements shadcn has a component for under the same name. */
export const RAW_CONTROLS: readonly string[] = ["button", "input", "select", "textarea", "label", "table", "dialog"];
/** One selector per element, so the message names the component to use; none in a workspace without shadcn. */
const rawControlsIn = (layout: PresetLayout, shadcn: boolean): { selector: string; message: string }[] =>
  !shadcn || !withUi(layout)
    ? []
    : RAW_CONTROLS.map((element) => ({
        selector: `JSXOpeningElement[name.type='JSXIdentifier'][name.name='${element}']`,
        message: `Use the shadcn component from ${UI[layout]} instead of a raw <${element}>; add a missing one with \`pnpm dlx shadcn add ${element}\`. If shadcn has no component for this, say so in the handoff before building it by hand.`,
      }));

/** A cast on require's result goes unchecked: TypeScript infers a generic require's type from the cast itself. */
const requireCast = {
  selector: "TSAsExpression > CallExpression[callee.name='require']",
  message: 'Give require its type instead of casting its result: require<typeof import("./<area>/<name>.js")>(...) (PocketBase layout).',
};
/** In a PocketBase backend require() is the module system, and the shape's own rule judges where it sits. */
const requireBanIn = (layout: PresetLayout) => [layout === "pocketbase" ? requireCast : requireCall];
const requireImportsIn = (layout: PresetLayout): RuleBlock["rules"] => (layout === "pocketbase" ? { "@typescript-eslint/no-require-imports": "off" } : {});
const workaroundsIn = (layout: PresetLayout) => [namedExports, neverCastIn(layout), computedImport, ...requireBanIn(layout)];
export const doubleCast = doubleCastIn("app");
export const workarounds = workaroundsIn("app");

/**
 * A package runs no dependency-cruiser, so its domain purity is a lint rule: no React, Next, Node built-in, server-only,
 * components/ or server code in src/domain/. Tests are exempt, as in an app.
 */
const PACKAGE_DOMAIN: RuleBlock = {
  files: ["src/domain/**/*.ts"],
  ignores: ["**/*.test.ts", "**/*.test-d.ts", "**/*.fixture.ts"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        paths: [...builtinModules, "server-only"],
        patterns: [
          {
            regex: "^(?:node:|(?:react|react-dom|next)(?:/|$))|(?:^|/)(?:components|server)(?:/|\\.(?:js|ts)x?$|$)",
            message: "Keep src/domain/ pure: put React UI in src/components/ and Node, Next or I/O code in src/server/ (package layout).",
          },
        ],
      },
    ],
  },
};

/**
 * node:test's runner awaits what test() and describe() return, so a test file calls them bare at its top. The option
 * matches a bare call by name and a member call such as test.skip() by the name of its type.
 */
const NODE_TEST_CALLS = { from: "package", package: "node:test", name: ["test", "it", "describe", "suite", "skip", "todo", "only"] };
/** Tests and the fixtures they share; a client-server workspace keeps both in test/, and nowhere else. */
const testFilesIn = (layout: PresetLayout): string[] =>
  layout === "client-server" ? ["test/**/*.ts"] : ["**/*.{test,fixture}.{ts,tsx}", ...(layout === "e2e" ? ["**/*.spec.ts", "**/*.setup.ts"] : [])];
/** Function limits for source code; a .tsx component is markup, so only a .ts function has a line limit. */
const structureIn = (layout: PresetLayout): RuleBlock[] => [
  {
    files: ["**/*.{ts,tsx}"],
    ignores: [...testFilesIn(layout), "**/*.test-d.{ts,tsx}"],
    rules: { "max-depth": ["error", { max: MAX_DEPTH }], "max-params": ["error", { max: MAX_PARAMS }], complexity: ["error", { max: MAX_COMPLEXITY }] },
  },
  {
    files: ["**/*.ts"],
    ignores: [...testFilesIn(layout), "**/*.test-d.{ts,tsx}"],
    rules: { "max-lines-per-function": ["error", { max: MAX_FUNCTION_LINES, skipBlankLines: true, skipComments: true }] },
  },
];
const nodeTestCallsIn = (layout: PresetLayout): RuleBlock["rules"] =>
  layout === "client-server" ? { "@typescript-eslint/no-floating-promises": ["error", { allowForKnownSafeCalls: [NODE_TEST_CALLS] }] } : {};

const BAN_TS_COMMENT = { "ts-check": true, "ts-ignore": true, "ts-expect-error": true, "ts-nocheck": true };

/** A type test (Vitest's `<name>.test-d.ts`) asserts a compile error with @ts-expect-error; the other directives stay banned there. */
const TYPE_TESTS: RuleBlock = {
  files: ["**/*.test-d.{ts,tsx}"],
  rules: { "@typescript-eslint/ban-ts-comment": ["error", { ...BAN_TS_COMMENT, "ts-expect-error": false }] },
};

type Setting = "error" | "off" | ["error", ...unknown[]];

export interface RuleBlock {
  files: string[];
  ignores?: string[];
  rules: Record<string, Setting>;
}

const consoleExemptionIn = (layout: PresetLayout): RuleBlock[] => (hasLog(layout) ? [{ files: CONSOLE[layout], rules: { "no-console": "off" } }] : []);

const banConsole = (message: string): Setting => ["error", { object: "console", message }];
/** The console ban with a message that names where logging belongs, outside the layout's own log helpers. */
const consoleBanIn = (layout: "electron" | "client-server", message: string): RuleBlock => ({
  files: ["**/*.{ts,tsx}"],
  ignores: CONSOLE[layout],
  rules: { "no-console": "off", "no-restricted-properties": banConsole(message) },
});
const ELECTRON_CONSOLE_BLOCK = consoleBanIn("electron", ELECTRON_CONSOLE.message);
/** Code that may not import the layout's log helper gets a message that does not send it there. */
const noLogIn = (files: string[], advice: string, helpers: string): RuleBlock => ({
  files,
  rules: { "no-restricted-properties": banConsole(`Do not log here: ${advice}; console is allowed only in ${helpers}.`) },
});
const electronConsoleIn = (files: string[], advice: string): RuleBlock => noLogIn(files, advice, "src/main/lib/log.ts (Electron layout)");
const CLIENT_SERVER_CONSOLE = [
  consoleBanIn("client-server", "Log through src/client/lib/log.ts or src/server/lib/log.ts, its side's one place console is allowed (client-server layout)."),
  noLogIn(
    ["src/shared/**/*.ts"],
    "return or throw the error so its caller can log it",
    "src/client/lib/log.ts and src/server/lib/log.ts (client-server layout)",
  ),
];
const ELECTRON_CONSOLE_OUTSIDE_MAIN = [
  electronConsoleIn(["src/{preload,renderer}/**/*.{ts,tsx}"], "let the error throw, or send it to the main process over a channel"),
  electronConsoleIn(["src/shared/**/*.ts"], "return or throw the error so its caller can log it"),
];

/**
 * The preset registers eslint-plugin-react-hooks under a name of its own. ESLint refuses two different plugin objects
 * under one name, and a project's config, or eslint-config-next, may hold another copy under `react-hooks`.
 */
export const HOOKS_PLUGIN = "harness-react-hooks";
/** Both hook rules as errors, and the project's two of the same kind off, so each finding is reported once. */
export const HOOK_RULES: RuleBlock["rules"] = {
  [`${HOOKS_PLUGIN}/rules-of-hooks`]: "error",
  [`${HOOKS_PLUGIN}/exhaustive-deps`]: "error",
  "react-hooks/rules-of-hooks": "off",
  "react-hooks/exhaustive-deps": "off",
};
/**
 * Where React code can sit: in an Electron app the renderer alone, elsewhere every TypeScript file but browser tests
 * and automation, where a Playwright fixture's `use` and a script's `use…` function are no hooks. A PocketBase backend
 * and the Node layouts run no React, and in a Playwright suite a fixture's `use` is no hook.
 */
const hooksIn = (layout: PresetLayout): RuleBlock[] => {
  if (layout === "pocketbase" || layout === "e2e" || layout === "service" || layout === "client-server") return [];
  if (layout === "electron") return [{ files: ["src/renderer/**/*.{ts,tsx}"], rules: HOOK_RULES }];
  return [{ files: ["**/*.{ts,tsx}"], ignores: ["e2e/**", "scripts/**", "tooling/**"], rules: HOOK_RULES }];
};

/** Registered under a name of the harness's own, for the reason HOOKS_PLUGIN has one. */
export const VITEST_PLUGIN = "harness-vitest";
const WEAK = "Assert the value itself (toBe, toEqual, toMatchObject); this matcher passes for almost any wrong value.";
const NEGATED = ["not.", "resolves.not.", "rejects.not."];
/** The plugin compares a key with the whole chain, so each modifier chain is a key of its own; not.toBeNull narrows a type and stays. */
export const WEAK_MATCHERS: Readonly<Record<string, string>> = Object.fromEntries(
  [
    ...["toBeDefined", "toBeTruthy", "toBeFalsy"].flatMap((matcher) => ["", "resolves.", "rejects.", ...NEGATED].map((modifier) => modifier + matcher)),
    ...NEGATED.map((modifier) => `${modifier}toBeUndefined`),
  ].map((chain) => [chain, WEAK]),
);

/** Whether `@vitest/eslint-plugin` resolves from the workspace; the preset and its check set the plugin's rules only then. */
export function usesVitestPlugin(workspaceDir: string): boolean {
  try {
    createRequire(path.join(workspaceDir, "package.json")).resolve("@vitest/eslint-plugin");
    return true;
  } catch {
    // Not installed yet: the preset lints without the plugin's rules until init's install line has run.
    return false;
  }
}

/** Vitest's test files and their fixtures: an e2e workspace's tests are Playwright's and a client-server one's node:test's. */
const vitestIn = (layout: PresetLayout, vitest: boolean): RuleBlock[] =>
  !vitest || layout === "e2e" || layout === "client-server"
    ? []
    : [
        {
          files: ["**/*.{test,fixture}.{ts,tsx}"],
          ignores: ["e2e/**"],
          rules: {
            [`${VITEST_PLUGIN}/expect-expect`]: ["error", { assertFunctionNames: ["expect", "expect*", "assert*"] }],
            [`${VITEST_PLUGIN}/no-restricted-matchers`]: ["error", WEAK_MATCHERS],
          },
        },
      ];

/**
 * The harness's own rules, block by block in the preset's order: the preset spreads them into its config, and the
 * presence check folds the blocks matching a probe path into the settings that path must have. Each block that sets
 * no-restricted-syntax replaces the earlier one's options, so with `shadcn` every one of them carries the raw controls.
 */
export function harnessRuleBlocks(layout: PresetLayout = "app", aliases?: ElectronAliases, shadcn = false, vitest = false): RuleBlock[] {
  const [workarounds, neverCast, doubleCast] = [workaroundsIn(layout), neverCastIn(layout), doubleCastIn(layout)];
  const controls = rawControlsIn(layout, shadcn);
  return [
    {
      files: ["**/*.{ts,tsx}"],
      rules: {
        "@typescript-eslint/ban-ts-comment": ["error", BAN_TS_COMMENT],
        "@typescript-eslint/no-explicit-any": "error",
        "@typescript-eslint/no-unsafe-assignment": "error",
        "@typescript-eslint/no-unsafe-member-access": "error",
        "@typescript-eslint/no-unsafe-call": "error",
        "@typescript-eslint/no-unsafe-return": "error",
        "@typescript-eslint/no-unsafe-argument": "error",
        "@typescript-eslint/no-floating-promises": "error",
        "@typescript-eslint/no-unnecessary-type-assertion": "error",
        "@typescript-eslint/switch-exhaustiveness-check": "error",
        "@typescript-eslint/no-non-null-assertion": "error",
        "no-console": "error",
        "no-eval": "error",
        "no-new-func": "error",
        "preserve-caught-error": "error",
        "no-nested-ternary": "error",
        "max-lines": ["error", { max: MAX_FILE_LINES, skipBlankLines: false, skipComments: true }],
        "no-restricted-syntax": ["error", ...workarounds, ...controls],
        ...requireImportsIn(layout),
      },
    },
    {
      files: ["**/*.{ts,tsx}"],
      ...(withAdapters(layout) ? { ignores: [ADAPTER_GLOBS[layout]] } : {}),
      rules: {
        "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "as", objectLiteralTypeAssertions: "never" }],
        "@typescript-eslint/no-unsafe-type-assertion": "error",
        "no-restricted-syntax": ["error", ...workarounds, doubleCast, ...controls],
      },
    },
    {
      // Tests load fixtures they just wrote and cast fixture data; the other workaround rules still apply.
      files: testFilesIn(layout),
      rules: {
        "@typescript-eslint/no-non-null-assertion": "off",
        "@typescript-eslint/no-unsafe-type-assertion": "off",
        "no-restricted-syntax": ["error", namedExports, neverCast, ...requireBanIn(layout), doubleCast, ...controls],
        ...nodeTestCallsIn(layout),
      },
    },
    TYPE_TESTS,
    ...structureIn(layout),
    ...(layout === "package" ? [PACKAGE_DOMAIN] : []),
    ...consoleExemptionIn(layout),
    ...hooksIn(layout),
    ...vitestIn(layout, vitest),
    ...(layout === "electron" ? [ELECTRON_CONSOLE_BLOCK, ...ELECTRON_CONSOLE_OUTSIDE_MAIN, ...electronBoundaryBlocks(aliases)] : []),
    ...(layout === "spa" ? viteBoundaryBlocks() : []),
    ...(layout === "service" ? nodeBoundaryBlocks() : []),
    ...(layout === "client-server" ? [...CLIENT_SERVER_CONSOLE, ...clientServerBoundaryBlocks()] : []),
  ];
}
