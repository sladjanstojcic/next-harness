import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../config.ts";
import { upstreamIn } from "../core/upstream.ts";
import { GENERATED_TYPE_GLOBS } from "../shapes/backend-folder.ts";
import { pocketbaseFolders } from "./workspace/own-tools.ts";
import { PROJECT_CONFIG_NAMES, TOOL_CONFIG_NAMES } from "../shapes/tool-config-names.ts";
import { PLAYWRIGHT_OUTPUT } from "./e2e.ts";
import { electronAliases } from "./electron-aliases.ts";
import { harnessRuleBlocks, HOOKS_PLUGIN, usesShadcn, usesVitestPlugin, VITEST_PLUGIN, type PresetLayout } from "./eslint-rules.ts";
import { call, defaultOf, isRecord, list, member, reactVersion, toolLoader } from "./workspace/load-tool.ts";

/** The generated shadcn files under the folder that holds shared/. */
const shadcnIn = (root: string): string[] => [`${root}shared/ui/**`, `${root}shared/lib/utils.ts`];
/** The generated database types in a backend/ folder, or in a package's server/. */
const generatedIn = (folder: string): string[] => GENERATED_TYPE_GLOBS.map((glob) => `${folder}${glob}`);
/** The files each layout does not write by hand: shadcn's, the database types of the Next and Vite layouts, PocketBase's declarations. */
const VENDORED: Record<PresetLayout, string[]> = {
  app: [...shadcnIn("src/"), ...generatedIn("src/backend/")],
  "app-root": [...shadcnIn(""), ...generatedIn("backend/")],
  package: [...shadcnIn("src/"), ...generatedIn("src/server/")],
  electron: shadcnIn("src/renderer/src/"),
  spa: [...shadcnIn("src/"), ...generatedIn("src/backend/")],
  pocketbase: ["types/pocketbase*.d.ts"],
  e2e: [],
  service: generatedIn("src/backend/"),
  "client-server": [],
  scripts: [],
};

/** A path as a glob that matches only itself, such as a route folder `[locale]`. */
const literalGlob = (file: string): string => file.replace(/[*?[\](){}!+@\\]/g, "\\$&");

/** The kit's files in the workspace at `root`, on the consumer's upstream list; none outside a git repository. */
function upstreamGlobs(root: string): string[] {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  if (top.status !== 0) return [];
  const gitRoot = top.stdout.trim();
  const workspacePath = path.relative(gitRoot, fs.realpathSync(root)).split(path.sep).join("/");
  return upstreamIn(gitRoot, workspacePath).map(literalGlob);
}

/**
 * The TypeScript tool configs at a workspace top, a Vitest config of the project's own (vitest.int.config.ts) and the
 * project's own tool configs such as drizzle.config.ts; a consumer's tsconfig leaves them out, so they are linted without types.
 */
const CONFIG_FILES = [
  ...Object.values(TOOL_CONFIG_NAMES)
    .flat()
    .filter((name) => name.endsWith(".ts")),
  "vitest.*.config.ts",
  ...PROJECT_CONFIG_NAMES,
];

export interface HarnessEslintOptions {
  /** The workspace folder holding tsconfig.json, for typed rules; ESLint and its plugins load from there. */
  root: string;
  /** "app-root" for an app without src/ (app/, modules/, shared/ at its top), "package" for a shared package, "electron" for an electron-vite app, "spa" for a Vite single-page app, "pocketbase" for a PocketBase backend, "e2e" for a folder of Playwright tests, "service" for a Node service, "client-server" for a command and a service in one package; an app's src/ layout by default. */
  layout?: PresetLayout;
  /** Adds the Next.js core-web-vitals and TypeScript configs. */
  next?: boolean;
  /**
   * False when the project's own config already brings ESLint's recommended rules, the TypeScript parser and plugin, and
   * any Next configs: the preset then adds only the harness's blocks, so no plugin is defined twice.
   */
  base?: boolean;
  /**
   * The package the project's own config takes its base from, such as `@repo/eslint-config`: a tool the workspace does not
   * install itself is loaded from there, so the preset runs the copies the project already runs.
   */
  toolsFrom?: string;
  /** Generated files the rules skip; the next-modules vendored paths of the layout by default. */
  vendored?: string[];
  /** A consumer leaves the vendored harness, which its tsconfig excludes, unlinted; the harness's own repository lints it. */
  harness?: "lint" | "ignore";
}

/** One flat-config entry, as far as the harness reads it. */
export interface EslintEntry {
  plugins?: Record<string, unknown>;
  [key: string]: unknown;
}

const isEntry = (value: unknown): value is EslintEntry => isRecord(value) && (value.plugins === undefined || isRecord(value.plugins));

function buildOutput(layout: PresetLayout): string[] {
  return [
    ...(layout === "electron" || layout === "spa" || layout === "pocketbase" ? ["dist/**"] : []),
    ...(layout === "pocketbase" ? ["pb_data/**"] : []),
    ...(layout === "e2e" ? PLAYWRIGHT_OUTPUT.map((folder) => `${folder}/**`) : []),
  ];
}

/** The harness's ESLint rules for a next-modules or package workspace; a project with its own config appends these after its entries. */
export function harnessEslint(options: HarnessEslintOptions): EslintEntry[] {
  const { root, layout = "app", next = false, base = true, harness = "ignore" } = options;
  const vendored = options.vendored ?? VENDORED[layout];
  // An Electron or create-vite project's tsconfig projects name src/ and its own configs, so harness.config.ts is in none of them.
  const untyped =
    layout === "electron" || layout === "spa" || layout === "service" || layout === "client-server" ? [...CONFIG_FILES, "harness.config.ts"] : CONFIG_FILES;
  const tool = toolLoader(root, options.toolsFrom);
  const eslint = tool("eslint/config");
  const tseslint = defaultOf(tool("typescript-eslint"));
  const disableTypeChecked = member(member(tseslint, "configs"), "disableTypeChecked");
  const parserOptions = { projectService: true, tsconfigRootDir: root };
  const ownTools = pocketbaseFolders(loadConfig(root).workspaces).map((folder) => `${folder}/**`);
  const vitest = usesVitestPlugin(root);
  const react = reactVersion(root);
  const ignored = [...vendored, ...ownTools, ...upstreamGlobs(root), ...(harness === "ignore" ? ["tooling/harness/**"] : [])];
  const recommended = (): unknown[] => [
    member(member(defaultOf(tool("@eslint/js")), "configs"), "recommended"),
    ...(next
      ? [...list(defaultOf(tool("eslint-config-next/core-web-vitals"))), ...list(defaultOf(tool("eslint-config-next/typescript")))]
      : list(member(member(tseslint, "configs"), "recommended"))),
  ];
  const entries = [
    call(member(eslint, "globalIgnores"), [
      [...ignored, ".next/**", "next-env.d.ts", "out/**", "build/**", ...buildOutput(layout), ".superpowers/**", ".serena/**"],
    ]),
    ...(base ? recommended() : []),
    {
      plugins: {
        [HOOKS_PLUGIN]: defaultOf(tool("eslint-plugin-react-hooks")),
        ...(vitest ? { [VITEST_PLUGIN]: defaultOf(tool("@vitest/eslint-plugin")) } : {}),
      },
    },
    ...harnessRuleBlocks(layout, layout === "electron" ? electronAliases(tool("typescript"), root) : undefined, usesShadcn(root), vitest).map((block, index) =>
      index === 0
        ? {
            ...block,
            languageOptions: base ? { parser: member(tseslint, "parser"), parserOptions } : { parserOptions },
            linterOptions: { noInlineConfig: true },
          }
        : block,
    ),
    ...(harness === "ignore" && isRecord(disableTypeChecked) ? [{ ...disableTypeChecked, files: untyped }] : []),
    ...(process.env.HARNESS_FAST_LINT === "1" ? [disableTypeChecked] : []),
    defaultOf(tool("eslint-config-prettier/flat")),
    // Under ESLint 10 eslint-plugin-react throws on its first file when a project's config sets the version to "detect".
    ...(react === undefined ? [] : [{ settings: { react: { version: react } } }]),
  ];
  return list(call(member(eslint, "defineConfig"), [entries])).filter(isEntry);
}
