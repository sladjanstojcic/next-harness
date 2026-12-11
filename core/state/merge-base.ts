import { git, remoteDefault } from "./applied-refs.ts";

/** The merge base of HEAD with the remote default branch; null without that branch or when a shallow checkout lacks the common commit. */
export function mergeBase(root: string): string | null {
  const remote = remoteDefault(root);
  return remote === undefined ? null : git(root, ["merge-base", "HEAD", remote.commit]);
}

/** A line that only names a module: an import, a re-export, or the `} from "..."` line that closes a multi-line list. */
const SPECIFIER_LINE = /^(?:(?:import|export)\b.*\bfrom\s*|\}\s*from\s*|import\s*)(["'])[^"']+\1;?$/;

/** Whether a renamed file's changed lines all name modules, as when a layout move rewrote only its imports. */
function onlySpecifiersChanged(root: string, base: string, from: string, to: string): boolean {
  const diff = git(root, ["diff", "--no-ext-diff", "--no-color", "--text", "-U0", `${base}:${from}`, `HEAD:${to}`]);
  return (
    diff !== null &&
    diff
      .split("\n@@")
      .slice(1)
      .flatMap((hunk) => hunk.split("\n").slice(1))
      .filter((line) => /^[+-]/.test(line))
      .every((line) => SPECIFIER_LINE.test(line.slice(1).trim()))
  );
}

/**
 * The workspace-relative files that differ between the merge base and HEAD, deleted files left out; null without a
 * merge base. A file git detects as renamed counts only when a line other than an import or re-export specifier changed.
 */
export function changedSinceMergeBase(root: string, workspacePath: string): string[] | null {
  const base = mergeBase(root);
  if (base === null) return null;
  const prefix = workspacePath === "" ? "" : `${workspacePath}/`;
  const fields = (
    git(root, ["diff", "--name-status", "-M", "--diff-filter=d", "-z", base, "HEAD", "--", workspacePath === "" ? "." : workspacePath]) ?? ""
  ).split("\0");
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
