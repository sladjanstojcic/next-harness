import path from "node:path";
import type { WorkspaceEntry } from "../../../config.ts";
import { nodeTsconfigTodo } from "../node/node-steps.ts";

/** The hand step of a node-client-server workspace: the options Node runs TypeScript with. */
function workspaceTodo(root: string, workspace: WorkspaceEntry): string[] {
  const dir = path.join(root, workspace.path);
  const { missing, hasPaths } = nodeTsconfigTodo(dir, workspace);
  const options = [...missing, ...(hasPaths ? ['no "paths"; imports are relative, with the .ts extension'] : [])];
  if (options.length === 0) return [];
  const tsconfig = path.posix.join(workspace.path, "tsconfig.json");
  return [`Set the compiler options Node runs TypeScript with (init does not edit them in ${tsconfig}): ${options.join(", ")}`];
}

/** The hand steps of every node-client-server workspace, for init's numbered list. */
export function clientServerTodo(root: string, workspaces: readonly WorkspaceEntry[]): string[] {
  return workspaces.filter((workspace) => workspace.shape === "node-client-server").flatMap((workspace) => workspaceTodo(root, workspace));
}
