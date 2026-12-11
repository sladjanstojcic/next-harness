import fs from "node:fs";
import path from "node:path";
import { OWN_VITEST_CONFIG, TOOL_CONFIG_NAMES } from "../../shapes/tool-config-names.ts";

// What every knip preset reads from a workspace: its package.json, the folders above it and its source files.

const IGNORE_DEPENDENCIES = [
  "server-only", // Imported by server.ts and server/ files; Vitest aliases it, so it may have no static importer yet.
  "cn", // Used only by the vendored shared/lib/utils.ts helper.
  "@base-ui/react", // Used by vendored shadcn primitives.
  "class-variance-authority", // Used by vendored shadcn variants.
  "lucide-react", // Used by vendored shadcn icons.
  "@stryker-mutator/core", // Run by the CI gate's mutation step through its binary, with no script naming it.
  "@stryker-mutator/vitest-runner", // Loaded by Stryker as a plugin.
];
/** Loaded by the harness's ESLint preset from the workspace, with no import knip can see. */
const PRESET_DEPENDENCIES = [
  "@eslint/js",
  "@vitest/eslint-plugin",
  "eslint-config-next",
  "eslint-config-prettier",
  "eslint-plugin-react-hooks",
  "typescript-eslint",
];

/** The package that brings each tool whose config or binary init adds to a workspace. */
const CONFIG_PACKAGES: readonly [keyof typeof TOOL_CONFIG_NAMES, string][] = [
  ["eslint", "eslint"],
  ["prettier", "prettier"],
  ["vitest", "vitest"],
  ["knip", "knip"],
  ["playwright", "@playwright/test"],
];
const BINARY_PACKAGES: Readonly<Record<string, string>> = {
  eslint: "eslint",
  prettier: "prettier",
  tsc: "typescript",
  vitest: "vitest",
  depcruise: "dependency-cruiser",
  knip: "knip",
  jscpd: "jscpd",
};

/** Whether a folder above the workspace installs the binary. */
function installedAbove(dir: string, binary: string): boolean {
  for (let current = path.dirname(path.resolve(dir)); ; current = path.dirname(current)) {
    if (fs.existsSync(path.join(current, "node_modules/.bin", binary))) return true;
    if (current === path.dirname(current)) return false;
  }
}

/**
 * A monorepo installs a tool once, at its root. Knip reads a tool's config and binary through the workspace's own
 * package.json, so there it would call the config an unused file and the script's binary unlisted: both are named here.
 */
function installedElsewhere(dir: string, packages: ReadonlySet<string>): { configs: string[]; binaries: string[] } {
  const manifest: unknown = fs.existsSync(path.join(dir, "package.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) : {};
  const scripts = typeof manifest === "object" && manifest !== null && "scripts" in manifest ? manifest.scripts : undefined;
  const commands = typeof scripts === "object" && scripts !== null ? Object.values(scripts).filter((script) => typeof script === "string") : [];
  const configs = (tool: keyof typeof TOOL_CONFIG_NAMES): string[] => TOOL_CONFIG_NAMES[tool].filter((name) => fs.existsSync(path.join(dir, name)));
  return {
    configs: CONFIG_PACKAGES.filter(([, name]) => !packages.has(name)).flatMap(([tool]) => configs(tool)),
    // In a monorepo a script may run any binary a folder above installs (`turbo`, the root's Prettier): none is unlisted.
    // The workspace's own copy is knip's to judge; a listed package can still lack the binary, as TypeScript 6 under
    // the name `typescript` brings `tsc6`, not `tsc`.
    binaries: [...new Set(commands.flatMap((command) => command.split(/[\s;&|]+/)))].filter((binary) => {
      if (!/^[\w@][\w@.-]*$/.test(binary) || !installedAbove(dir, binary)) return false;
      const bins = path.join(dir, "node_modules/.bin");
      const listed = packages.has(BINARY_PACKAGES[binary] ?? "") && !fs.existsSync(bins);
      return !listed && !fs.existsSync(path.join(bins, binary));
    }),
  };
}

const SKIPPED_FOLDERS = ["node_modules", ".next", "dist", "build", "out"];

/** The workspace's source files, without dependencies and build output. */
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name.startsWith(".") || SKIPPED_FOLDERS.includes(entry.name) ? [] : sourceFiles(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

/**
 * Test code knip's Vitest plugin does not know, as plain entries, each listed once a file exists: type tests, which the
 * Vitest preset's include leaves out, fixtures, and a Vitest config of the project's own, which production mode would
 * otherwise call unused; production mode leaves plain entries out of its entries and project.
 */
export function testEntries(dir: string): string[] {
  const files = sourceFiles(dir);
  return [
    ...(fs.readdirSync(dir).some((name) => OWN_VITEST_CONFIG.test(name)) ? ["vitest.*.config.ts"] : []),
    ...(files.some((file) => /\.test-d\.tsx?$/.test(file)) ? ["**/*.test-d.{ts,tsx}"] : []),
    ...(files.some((file) => /\.fixture\.tsx?$/.test(file)) ? ["**/*.fixture.{ts,tsx}"] : []),
  ];
}

/**
 * React and its types where every use is JSX: the automatic runtime needs them and no file imports them, so knip would
 * call them unused. A workspace that imports React anywhere needs no entry, and knip would call one stale.
 */
function jsxRuntime(dir: string): string[] {
  const files = sourceFiles(dir);
  const importsReact = (file: string): boolean => /["']react(?:\/[^"']*)?["']/.test(fs.readFileSync(file, "utf8"));
  return files.some((file) => file.endsWith(".tsx")) && !files.some(importsReact) ? ["react", "@types/react"] : [];
}

/** The preset's packages the workspace's own ESLint config does not import itself; knip would call an ignored used one a stale entry. */
function presetOnly(dir: string): string[] {
  const file = TOOL_CONFIG_NAMES.eslint.find((name) => fs.existsSync(path.join(dir, name)));
  const own = file === undefined ? "" : fs.readFileSync(path.join(dir, file), "utf8");
  return PRESET_DEPENDENCIES.filter((name) => !own.includes(`"${name}`) && !own.includes(`'${name}`));
}

function declared(dir: string): Set<string> {
  const value: unknown = fs.existsSync(path.join(dir, "package.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) : {};
  if (typeof value !== "object" || value === null) return new Set();
  const groups = ["dependencies" in value ? value.dependencies : undefined, "devDependencies" in value ? value.devDependencies : undefined];
  return new Set(groups.flatMap((group) => (typeof group === "object" && group !== null ? Object.keys(group) : [])));
}

/** What both presets read from the workspace's package.json and the folders above it: configs to ignore, and the dependency and binary lists. */
export function fromManifest(
  dir: string,
  used: readonly string[] = [],
): { configs: string[]; lists: { ignoreDependencies: string[]; ignoreBinaries?: string[] } } {
  const packages = declared(dir);
  const { configs, binaries } = installedElsewhere(dir, packages);
  const ignoreDependencies = [...IGNORE_DEPENDENCIES, ...presetOnly(dir), ...jsxRuntime(dir), ...used].filter((name) => packages.has(name));
  return { configs, lists: { ignoreDependencies, ...(binaries.length === 0 ? {} : { ignoreBinaries: binaries }) } };
}
