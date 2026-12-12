import path from "node:path";
import { CONFIG_FILE, sourceRootOf, type WorkspaceEntry } from "../../config.ts";
import { compilerOptionsInForce, tsconfigFiles, typecheckProjects } from "../../tools/typescript.ts";
import { indentOf, isObject, readJson, writer, type Step } from "./files.ts";

const HARNESS_DIR = "tooling/harness";
/** TypeScript's own exclude when a tsconfig names none; adding an entry must not drop it. */
const DEFAULT_EXCLUDE = ["node_modules"];

const ALIAS = "@/*";

/** The `paths` and `baseUrl` in force for a tsconfig, with every file it extends; none when the chain sets none or cannot be read. */
function inForce(file: string): { paths: Record<string, unknown>; baseUrl?: string } {
  const options = compilerOptionsInForce(file);
  return { paths: options?.paths ?? {}, ...(options?.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }) };
}

/** The alias as the tsconfig holds it: on the source root, relative to the folder `paths` resolve against. */
function aliasFrom(folder: string, sources: string): string[] {
  const relative = path.relative(folder, sources).split(path.sep).join("/");
  return [`${relative.startsWith("..") ? relative : `./${relative}`}/*`.replace("//", "/")];
}

const byHandText = (alias: string[]): string => `\n    "compilerOptions": { "paths": { "${ALIAS}": ${JSON.stringify(alias)} } }`;

/** Where the `@/*` alias goes: into compilerOptions.paths, or into a line the user adds by hand; none when the chain maps it. */
function aliasEdit(file: string, sources: string, options: Record<string, unknown>): { alias: string[] } | { hand: string } | undefined {
  const { paths, baseUrl } = inForce(file);
  if (paths[ALIAS] !== undefined) return undefined;
  const folder = path.dirname(file);
  if (baseUrl !== undefined && path.relative(folder, baseUrl) !== "") {
    // `paths` resolve against a baseUrl in force, so a value written for the tsconfig's own folder would point elsewhere.
    return {
      hand: `; its baseUrl is ${path.relative(folder, baseUrl).split(path.sep).join("/")}, and paths resolve against it, so add this one by hand:${byHandText(aliasFrom(baseUrl, sources))}`,
    };
  }
  // `paths` replaces the one a tsconfig extends, so mappings that come from there cannot be kept by writing here.
  if (!isObject(options.paths) && Object.keys(paths).length > 0)
    return { hand: `; it extends other paths, so add this one to them by hand:${byHandText(aliasFrom(folder, sources))}` };
  return { alias: aliasFrom(folder, sources) };
}

/**
 * The thin configs import the presets with `.ts` paths, and the vendored harness is the harness's, not the project's,
 * to type-check: the workspace's tsconfig allows `.ts` imports and excludes the harness, where it sits inside the
 * workspace, and `presetConfigs`, the tool configs that import a preset. `exclude` alone does not stop the compiler at an
 * import, so a config left in the program would pull the harness's sources in under the project's own settings.
 *
 * A next-modules workspace also needs `@/*` on its source root: the content rules read that alias and the starter files
 * import through it. create-turbo's app tsconfig has no `paths`, so the step adds it where the chain maps none.
 */
export function tsconfigStep(root: string, workspace: WorkspaceEntry, force: boolean, presetConfigs: readonly string[], ownHarness = false): Step {
  const target = workspace.path === "" ? "tsconfig.json" : `${workspace.path}/tsconfig.json`;
  const file = path.join(root, target);
  // The harness's own repository type-checks the harness as its code.
  const left = [...(workspace.path === "" && !ownHarness ? [HARNESS_DIR] : []), ...presetConfigs];
  const sources = workspace.shape === "next-modules" ? path.join(path.dirname(file), sourceRootOf(workspace)) : undefined;
  const aliasByHand = sources === undefined ? "" : byHandText(aliasFrom(path.dirname(file), sources));
  let config: Record<string, unknown> | undefined;
  try {
    config = readJson(file, target);
  } catch {
    // a tsconfig with comments or no object at its top must not stop init; the todo carries the edit
    const manual = `\n    "compilerOptions": { "allowImportingTsExtensions": true }\n    "exclude": [..., ${left.map((entry) => `"${entry}"`).join(", ")}]`;
    return { target, status: "kept", detail: `has comments or is not plain JSON; set by hand:${manual}${aliasByHand}`, todo: true };
  }
  if (config === undefined) {
    return {
      target,
      status: "kept",
      detail: `none; give the one you add compilerOptions.allowImportingTsExtensions: true and exclude ${left.join(", ")}`,
      todo: true,
    };
  }
  return tsconfigUpdate({ file, target, left, sources, force, ownHarness }, config);
}

interface TsconfigPlan {
  file: string;
  target: string;
  left: string[];
  sources: string | undefined;
  force: boolean;
  ownHarness: boolean;
}

function tsconfigUpdate({ file, target, left, sources, force, ownHarness }: TsconfigPlan, config: Record<string, unknown>): Step {
  const options = isObject(config.compilerOptions) ? config.compilerOptions : {};
  const changes: string[] = [];
  let next: Record<string, unknown> = config;
  if (options.allowImportingTsExtensions !== true) {
    if (options.allowImportingTsExtensions !== undefined && !force) {
      return { target, status: "conflict", detail: "compilerOptions.allowImportingTsExtensions is false; --force sets it to true" };
    }
    next = { ...next, compilerOptions: { ...options, allowImportingTsExtensions: true } };
    changes.push("compilerOptions.allowImportingTsExtensions: true");
  }
  const edit = sources === undefined ? undefined : aliasEdit(file, sources, options);
  const hand = edit !== undefined && "hand" in edit ? edit.hand : "";
  if (edit !== undefined && "alias" in edit) {
    const compilerOptions = isObject(next.compilerOptions) ? next.compilerOptions : options;
    next = { ...next, compilerOptions: { ...compilerOptions, paths: { ...(isObject(options.paths) ? options.paths : {}), [ALIAS]: edit.alias } } };
    changes.push(`compilerOptions.paths "${ALIAS}": ${JSON.stringify(edit.alias)}`);
  }
  const exclude: unknown[] = Array.isArray(config.exclude) ? config.exclude.map((entry: unknown) => entry) : DEFAULT_EXCLUDE;
  const added = left.filter((entry) => !exclude.includes(entry));
  if (added.length > 0) {
    next = { ...next, exclude: [...exclude, ...added] };
    changes.push(`exclude ${added.join(", ")}`);
  }
  if (changes.length === 0) {
    const kept = ownHarness ? "allows .ts imports" : "allows .ts imports and leaves the harness out";
    if (hand === "") return { target, status: "unchanged", detail: kept };
    return { target, status: "kept", detail: `${kept}${hand}`, todo: true };
  }
  const apply = writer(file, `${JSON.stringify(next, null, indentOf(file))}\n`);
  return { target, status: "updated", detail: `${changes.join(", ")}${hand}`, ...(hand === "" ? {} : { todo: true }), apply };
}

/** The folder an Electron app keeps the contract between its three programs in. */
const SHARED_CONTRACT = "src/shared/**/*";

/** Whether a project's `include` already reads the contract folder `src/shared/`. */
const readsShared = (include: readonly unknown[]): boolean =>
  include.some(
    (entry) => typeof entry === "string" && (/^(?:\.\/)?src(?:\/\*\*(?:\/\*(?:\.tsx?)?)?)?$/.test(entry) || /^(?:\.\/)?src\/shared(?:\/|$)/.test(entry)),
  );

/**
 * A workspace that is type-checked project by project, as an electron-vite one: its tsconfig.json names no file, so the
 * step above has nothing to change there. A project that takes files from the workspace's top (`*.config.ts`) would reach
 * the harness through harness.config.ts and the tool configs that import a preset; nothing imports those files, so leaving
 * them out of that project's `exclude` is enough. That project also takes `scripts/` and `e2e/`, the code beside `src/`.
 * Every project of an Electron app also takes `src/shared/`, the contract its three programs share.
 * Any other workspace gets the one step above.
 */
export function tsconfigSteps(root: string, workspace: WorkspaceEntry, force: boolean, presetConfigs: readonly string[], ownHarness = false): Step[] {
  const dir = path.join(root, workspace.path);
  const projects = typecheckProjects(dir, workspace);
  if (projects.length === 0) return [tsconfigStep(root, workspace, force, presetConfigs, ownHarness)];
  const left = [...(workspace.path === "" && !ownHarness ? [HARNESS_DIR, CONFIG_FILE] : []), ...presetConfigs];
  return projects.flatMap((project): Step[] => {
    const file = path.join(dir, project);
    const readsTop = tsconfigFiles(file).some((source) => path.relative(dir, path.dirname(source)) === "");
    const contract = workspace.shape === "electron-vite";
    if (!readsTop && !contract) return [];
    const target = path.posix.join(workspace.path, project);
    // The same project checks the code beside src/: without these, a first file in scripts/ or e2e/ would need a locked edit.
    const beside = readsTop ? [...(workspace.path === "" ? ["scripts/**/*.ts"] : []), "e2e/**/*.ts"] : [];
    const includeByHand = [...beside, ...(contract ? [SHARED_CONTRACT] : [])];
    const byHand = [
      ...(includeByHand.length === 0 ? [] : [`"include": [..., ${includeByHand.map((entry) => `"${entry}"`).join(", ")}]`]),
      ...(readsTop ? [`"exclude": [..., ${left.map((entry) => `"${entry}"`).join(", ")}]`] : []),
    ].join("\n    ");
    let config: Record<string, unknown> | undefined;
    try {
      config = readJson(file, target);
    } catch {
      // a tsconfig with comments or no object at its top must not stop init; the todo carries the edit
      return [{ target, status: "kept", detail: `has comments or is not plain JSON; set by hand:\n    ${byHand}`, todo: true }];
    }
    return config === undefined ? [] : projectUpdate({ file, target, readsTop, contract, beside, left }, config);
  });
}

interface ProjectPlan {
  file: string;
  target: string;
  readsTop: boolean;
  contract: boolean;
  beside: string[];
  left: string[];
}

function projectUpdate({ file, target, readsTop, contract, beside, left }: ProjectPlan, config: Record<string, unknown>): Step[] {
  const exclude: unknown[] = Array.isArray(config.exclude) ? config.exclude.map((entry: unknown) => entry) : DEFAULT_EXCLUDE;
  const added = readsTop ? left.filter((entry) => !exclude.includes(entry)) : [];
  const include: unknown[] | undefined = Array.isArray(config.include) ? config.include.map((entry: unknown) => entry) : undefined;
  // Every project of an Electron app reads the contract between its three programs, for the same reason.
  const wanted = [...beside, ...(contract && include !== undefined && !readsShared(include) ? [SHARED_CONTRACT] : [])];
  const included = include === undefined ? [] : wanted.filter((entry) => !include.includes(entry));
  if (added.length === 0 && included.length === 0) return readsTop ? [{ target, status: "unchanged", detail: "leaves the harness and its configs out" }] : [];
  const next = {
    ...config,
    ...(include === undefined || included.length === 0 ? {} : { include: [...include, ...included] }),
    ...(added.length === 0 ? {} : { exclude: [...exclude, ...added] }),
  };
  const changes = [...(included.length === 0 ? [] : [`include ${included.join(", ")}`]), ...(added.length === 0 ? [] : [`exclude ${added.join(", ")}`])];
  const apply = writer(file, `${JSON.stringify(next, null, indentOf(file))}\n`);
  return [{ target, status: "updated", detail: changes.join(", "), apply }];
}
