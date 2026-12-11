import { git, remoteDefault } from "./applied-refs.ts";

/** The merge base of HEAD with the remote default branch; null without that branch or when a shallow checkout lacks the common commit. */
export function mergeBase(root: string): string | null {
  const remote = remoteDefault(root);
  return remote === undefined ? null : git(root, ["merge-base", "HEAD", remote.commit]);
}

/** The module string of an import or re-export, wherever it sits in the line. */
const MODULE_STRING = /(\bfrom\s*|^import\s*)(["'])[^"']*\2/;

/** A changed line with its module string blanked and its closing semicolon dropped, so a path-only rewrite compares equal. */
const blanked = (line: string): string =>
  line
    .trim()
    .replace(MODULE_STRING, '$1""')
    .replace(/;(\s*(?:\/\/.*)?)$/, "$1");

/** Whether a renamed file's removed and added lines are the same once their module paths are blanked. */
function onlySpecifiersChanged(root: string, base: string, from: string, to: string): boolean {
  const diff = git(root, ["diff", "--no-ext-diff", "--no-color", "--text", "-U0", `${base}:${from}`, `HEAD:${to}`]);
  if (diff === null) return false;
  const changed = diff
    .split("\n@@")
    .slice(1)
    .flatMap((hunk) => hunk.split("\n").slice(1));
  const side = (sign: string): string =>
    changed
      .filter((line) => line.startsWith(sign))
      .map((line) => blanked(line.slice(1)))
      .sort()
      .join("\n");
  return side("-") === side("+");
}

/**
 * The workspace-relative files that differ between the merge base and HEAD, deleted files left out; null without a
 * merge base. A file git detects as renamed counts only when a line other than an import or re-export specifier changed.
 */
export function changedSinceMergeBase(root: string, workspacePath: string): string[] | null {
  const base = mergeBase(root);
  if (base === null) return null;
  const prefix = workspacePath === "" ? "" : `${workspacePath}/`;
  // The whole repository, so a move into the workspace from another one is seen as a rename.
  const fields = (git(root, ["diff", "--name-status", "-M", "--diff-filter=d", "-z", base, "HEAD"]) ?? "").split("\0");
  const changed: string[] = [];
  for (let status = fields.shift(); status !== undefined && status !== ""; status = fields.shift()) {
    const file = fields.shift() ?? "";
    if (!status.startsWith("R")) changed.push(file);
    else {
      const to = fields.shift() ?? "";
      if (!onlySpecifiersChanged(root, base, file, to)) changed.push(to);
    }
  }
  return changed.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length));
}
