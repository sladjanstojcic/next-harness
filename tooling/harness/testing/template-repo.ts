import fs from "node:fs";
import path from "node:path";
import { makeRepo, type RepoFixture } from "./temp-repo.ts";

const template = path.resolve(import.meta.dirname, "../../..");

/** Template-relative paths of every file under a template folder. */
function filesUnder(dir: string): string[] {
  return fs.readdirSync(path.join(template, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(file) : [file];
  });
}

/** The presets, the harness files they import, the guides init writes from and the harness's package.json, as a subtree holds them. */
const PRESETS = [
  "tooling/harness/package.json",
  "tooling/harness/config.ts",
  "tooling/harness/root-config.ts",
  "tooling/harness/shape-names.ts",
  "tooling/harness/shapes/backend-folder.ts",
  "tooling/harness/shapes/limits.ts",
  "tooling/harness/shapes/shape.ts",
  "tooling/harness/shapes/tool-config-names.ts",
  "tooling/harness/shapes/pocketbase/own-tools.ts",
  "tooling/harness/shapes/node/server-condition.ts",
  "tooling/harness/core/init/bootstrap.ts",
  "tooling/harness/core/init/files.ts",
  "tooling/harness/core/upstream.ts",
  // The presets' and the guides' own tests import harness files a fixture does not hold; a related-test run there would fail on them.
  ...[...filesUnder("tooling/harness/presets"), ...filesUnder("tooling/harness/guides")].filter((file) => !file.endsWith(".test.ts")),
];

/** A project from this template; `stack` gives it the components.json the template has, for a test that runs the full audit. */
export function templateRepo(files: Record<string, string> = {}, options: { stack?: boolean } = {}) {
  const configs = [
    "package.json",
    "tsconfig.json",
    "eslint.config.ts",
    "prettier.config.ts",
    "src/shared/lib/utils.ts",
    "knip.config.ts",
    "vitest.config.ts",
    ".dependency-cruiser.json",
    ".jscpd.json",
    ".gitignore",
    ...PRESETS,
  ];
  const repo = makeRepo(
    {
      ...Object.fromEntries(configs.map((file) => [file, fs.readFileSync(path.join(template, file), "utf8")])),
      "src/app/page.tsx": "export default function Page() { return <main>Hello</main>; }\n",
      "src/app/layout.tsx": "export default function Layout({ children }: { children: React.ReactNode }) { return <html><body>{children}</body></html>; }\n",
      ...files,
    },
    { agents: true, ...options },
  );
  linkModules(repo);
  return repo;
}

/**
 * Links the template's node_modules. A real checkout holds a folder that `node_modules/` ignores; git sees the link as a
 * file, so the repository's own exclude list names it, or every "differs from HEAD" check would count it.
 */
function linkModules(repo: RepoFixture, folder = ""): void {
  fs.symlinkSync(path.join(template, "node_modules"), path.join(repo.root, folder, "node_modules"), "dir");
  fs.appendFileSync(path.join(repo.root, repo.git("rev-parse", "--git-path", "info/exclude").trim()), `/${path.posix.join(folder, "node_modules")}\n`);
}

/**
 * A project before init: the presets as a subtree holds them, the template's node_modules, no tool configs and no git
 * hooks path. `modules` is the folder that holds node_modules: the root, or a workspace as pnpm installs a monorepo;
 * false leaves the install to the caller.
 * `agents` gives it the AGENTS.md init writes, for a fixture that stands for the project after adoption.
 */
export function consumerRepo(files: Record<string, string>, modules: string | false = "", options: Parameters<typeof makeRepo>[1] = {}) {
  const repo = makeRepo({ ...Object.fromEntries(PRESETS.map((file) => [file, fs.readFileSync(path.join(template, file), "utf8")])), ...files }, options);
  repo.git("config", "--unset", "core.hooksPath");
  if (modules !== false) linkModules(repo, modules);
  return repo;
}
