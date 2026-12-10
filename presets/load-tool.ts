import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/**
 * The real folder of a package the workspace can import, from the nearest node_modules up the tree to `stop`, else to the
 * file system root; undefined when it is not installed. Not Node's resolver, which also reads NODE_PATH.
 */
export function packageFolder(root: string, name: string, stop?: string): string | undefined {
  for (let current = path.resolve(root); ; current = path.dirname(current)) {
    const folder = path.join(current, "node_modules", name);
    if (fs.existsSync(path.join(folder, "package.json"))) return fs.realpathSync(folder);
    if (current === path.dirname(current) || (stop !== undefined && current === path.resolve(stop))) return undefined;
  }
}

/**
 * TypeScript 7 ships no JavaScript API, which typescript-eslint needs. TypeScript 6 installed under the name `typescript`
 * gives it one; that package's binary is `tsc6`, so `tsc` stays the project's own.
 */
export const TYPESCRIPT_API = "typescript@npm:@typescript/typescript6@^6.0.2";
const API_REASON =
  "typescript-eslint needs TypeScript's JavaScript API and TypeScript 7 has none, so the alias installs TypeScript 6 under the name typescript";
export const TYPESCRIPT_API_REASON = `${API_REASON}, while \`tsc\` stays the project's own`;

/**
 * In a workspace no folder above provides `tsc` for, the alias would replace the project's only TypeScript 7 and its
 * binary; a second alias keeps that version under another name, whose binary is still `tsc`.
 */
export const typescriptNative = (version: string): string => `typescript-native@npm:typescript@${version}`;
export const TYPESCRIPT_NATIVE_REASON = `${API_REASON}, and as no folder above the workspace holds a TypeScript, the second alias keeps TypeScript 7 under the name typescript-native, whose binary \`tsc\` stays the project's own`;

/** The version of a package a folder resolves; undefined when none is installed. */
function installedVersion(root: string, name: string): string | undefined {
  const folder = packageFolder(root, name);
  if (folder === undefined) return undefined;
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
  return isRecord(manifest) && typeof manifest.version === "string" ? manifest.version : "";
}

export const typescriptVersion = (root: string): string | undefined => installedVersion(root, "typescript");

/** The version of the `react` a workspace resolves; undefined in a workspace without React. */
export const reactVersion = (root: string): string | undefined => installedVersion(root, "react");

/** Whether the `typescript` a folder resolves is 7 or newer. */
export const lacksTypescriptApi = (root: string): boolean => Number((typescriptVersion(root) ?? "").split(".")[0]) >= 7;

/**
 * What to add for a tool that refuses TypeScript 7, as init's install line gives it: when the workspace's own typescript
 * is the only one up the tree, the TypeScript 6 alias would take its `tsc`, so the second alias keeps it.
 */
function typescriptApiAdvice(root: string): string {
  const own = fs.existsSync(path.join(root, "node_modules/typescript/package.json"));
  if (!own || packageFolder(path.dirname(path.resolve(root)), "typescript") !== undefined)
    return `${TYPESCRIPT_API_REASON}. Add "${TYPESCRIPT_API}" to that workspace`;
  return `${TYPESCRIPT_NATIVE_REASON}. Add "${TYPESCRIPT_API}" and ${typescriptNative(typescriptVersion(root) ?? "")} to that workspace`;
}

const isMissing = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "MODULE_NOT_FOUND";

/**
 * Loads tool packages from the workspace that calls a preset. The harness depends on none of them, and in a monorepo they
 * sit in the workspace's node_modules, which an import from the harness folder does not reach. A tool the workspace does
 * not install is then loaded from `from`, the package its own lint config takes its base from: that copy is the one the
 * project already runs, where a second one could be a version its TypeScript refuses.
 */
export function toolLoader(root: string, from?: string): (request: string) => unknown {
  const shared = from === undefined ? undefined : packageFolder(root, from);
  const loaders = [root, ...(shared === undefined ? [] : [shared])].map((folder) => createRequire(path.join(folder, "package.json")));
  return (request) => {
    let first: unknown;
    for (const load of loaders) {
      try {
        const loaded: unknown = load(request);
        return loaded;
      } catch (error) {
        first ??= error;
        if (!isMissing(error)) break;
      }
    }
    const reason = first instanceof Error ? first.message : String(first);
    const where = from === undefined ? root : `${root} or from ${from}`;
    const advice = !isMissing(first) && lacksTypescriptApi(root) ? typescriptApiAdvice(root) : "install it in that workspace";
    throw new Error(`The harness preset cannot load ${request} from ${where}; ${advice}. ${reason}`, { cause: first });
  };
}

/** A property of a loaded module, or undefined when the value has none; some packages export a function that carries the rest. */
export const member = (value: unknown, key: string): unknown =>
  (typeof value === "object" || typeof value === "function") && value !== null ? Reflect.get(value, key) : undefined;

/** The default export of an ES module or of a transpiled CommonJS one; a plain CommonJS export as it is. */
export const defaultOf = (loaded: unknown): unknown => (isRecord(loaded) && "default" in loaded ? loaded.default : loaded);

export function call(target: unknown, args: unknown[]): unknown {
  if (typeof target !== "function") throw new Error("A tool package the harness preset loaded lacks a function the preset calls.");
  return Reflect.apply(target, undefined, args);
}

export function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === undefined ? [] : [value];
}
