import path from "node:path";
import type { WorkspaceEntry } from "../../../config.ts";
import { isObject, readJson } from "../files.ts";
import { nodeTsconfigTodo } from "../node/node-steps.ts";

/** The package.json fields whose packages Node loads at run time, which bin/ and src/ are delivered without. */
const RUNTIME_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies"];

/** The hand steps of a node-client-server workspace: no package at run time, and the options Node runs TypeScript with. */
function workspaceTodo(root: string, workspace: WorkspaceEntry): string[] {
  const dir = path.join(root, workspace.path);
  const label = (file: string): string => path.posix.join(workspace.path, file);
  const manifest = readJson(path.join(dir, "package.json"), label("package.json")) ?? {};
  const packages = [
    ...new Set(
      RUNTIME_FIELDS.flatMap((field) => {
        const listed = manifest[field];
        return isObject(listed) ? Object.keys(listed) : [];
      }),
    ),
  ];
  const { missing, hasPaths } = nodeTsconfigTodo(dir, workspace);
  const options = [...missing, ...(hasPaths ? ['no "paths"; imports are relative, with the .ts extension'] : [])];
  return [
    ...(packages.length === 0
      ? []
      : [
          `Move ${packages.join(", ")} to devDependencies (init does not edit ${label("package.json")}): bin/ and src/ are delivered without node_modules, so they take a package's types with import type and nothing else`,
        ]),
    ...(options.length === 0
      ? []
      : [`Set the compiler options Node runs TypeScript with (init does not edit them in ${label("tsconfig.json")}): ${options.join(", ")}`]),
  ];
}

/** The hand steps of every node-client-server workspace, for init's numbered list. */
export function clientServerTodo(root: string, workspaces: readonly WorkspaceEntry[]): string[] {
  return workspaces.filter((workspace) => workspace.shape === "node-client-server").flatMap((workspace) => workspaceTodo(root, workspace));
}
