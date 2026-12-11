import path from "node:path";
import type { WorkspaceEntry } from "../../../config.ts";
import { SERVER_CONDITION, serverPackages, withoutServerCondition } from "../../../presets/workspace/server-condition.ts";
import { compilerOptionsInForce } from "../../../tools/typescript.ts";
import { nodeTsconfigFindings } from "../../audit/tsconfig/tsconfig-node.ts";
import { isObject, readJson } from "../files.ts";

/** Node loads src/ as ES modules, and `#/` resolves through package.json, since Node applies no tsconfig paths. */
const IMPORTS = { "#/*": "./src/*" };

/**
 * The settings Node needs that the workspace's tsconfig.json does not have in force, but the one init's own tsconfig
 * step sets in an eslint-prettier workspace; and whether it sets "paths", which Node does not apply.
 */
export function nodeTsconfigTodo(dir: string, workspace: WorkspaceEntry): { missing: string[]; hasPaths: boolean } {
  const options = compilerOptionsInForce(path.join(dir, "tsconfig.json")) ?? {};
  const findings = nodeTsconfigFindings("tsconfig.json", options, workspace.shape);
  const isPaths = (message: string): boolean => message.startsWith("compilerOptions.paths ");
  const initSets = workspace.tools === "eslint-prettier" ? "allowImportingTsExtensions" : undefined;
  const missing = findings
    .filter(({ message }) => !isPaths(message))
    .map(({ message }) => /set (.*?), since/.exec(message)?.[1] ?? "")
    .filter((setting) => setting !== "" && (initSets === undefined || !setting.includes(initSets)));
  return { missing, hasPaths: findings.some(({ message }) => isPaths(message)) };
}

/**
 * The hand steps of a node-service workspace: its package.json makes src/ ES modules with the `#/` map, and its
 * tsconfig.json has the options Node runs TypeScript with. Init's own tsconfig step sets allowImportingTsExtensions,
 * in the eslint-prettier workspaces it writes configs for.
 */
function workspaceTodo(root: string, workspace: WorkspaceEntry, workspaces: readonly WorkspaceEntry[]): string[] {
  const dir = path.join(root, workspace.path);
  const label = (file: string): string => path.posix.join(workspace.path, file);
  const manifest = readJson(path.join(dir, "package.json"), label("package.json")) ?? {};
  const imports = isObject(manifest.imports) ? manifest.imports : {};
  const esModules = manifest.type === "module" && imports["#/*"] === IMPORTS["#/*"];
  const { missing, hasPaths } = nodeTsconfigTodo(dir, workspace);
  const packages = serverPackages(root, workspaces, dir).map(({ name }) => name);
  const plain = packages.length === 0 ? [] : withoutServerCondition(dir).map(({ file, line }) => label(file) + (line === undefined ? "" : `:${String(line)}`));
  return [
    ...(plain.length === 0
      ? []
      : [
          `Start Node with ${SERVER_CONDITION} wherever ${plain.join(" and ")} runs src/ (init does not edit them), because ${packages.join(", ")} imports "server-only" in src/server.ts and plain Node throws on it`,
        ]),
    ...(esModules
      ? []
      : [
          `Make Node load src/ as ES modules and resolve #/ to it (init does not edit ${label("package.json")}): add "type": "module" and "imports": ${JSON.stringify(IMPORTS)}`,
        ]),
    ...(missing.length === 0
      ? []
      : [`Set the compiler options Node runs TypeScript with (init does not edit them in ${label("tsconfig.json")}): ${missing.join(", ")}`]),
    ...(hasPaths
      ? [
          `Remove "paths" from compilerOptions (init does not edit ${label("tsconfig.json")}) and import through package.json "imports" (#/*): Node does not apply tsconfig paths`,
        ]
      : []),
  ];
}

/** The hand steps of every node-service workspace, for init's numbered list. */
export function nodeTodo(root: string, workspaces: readonly WorkspaceEntry[]): string[] {
  return workspaces.filter((workspace) => workspace.shape === "node-service").flatMap((workspace) => workspaceTodo(root, workspace, workspaces));
}
