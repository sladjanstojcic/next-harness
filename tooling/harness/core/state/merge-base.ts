import { git, remoteDefault } from "./applied-refs.ts";

/** The merge base of HEAD with the remote default branch; null without that branch or when a shallow checkout lacks the common commit. */
export function mergeBase(root: string): string | null {
  const remote = remoteDefault(root);
  return remote === undefined ? null : git(root, ["merge-base", "HEAD", remote.commit]);
}

/** The workspace-relative files that differ between the merge base and HEAD, deleted files left out; null without a merge base. */
export function changedSinceMergeBase(root: string, workspacePath: string): string[] | null {
  const base = mergeBase(root);
  if (base === null) return null;
  const prefix = workspacePath === "" ? "" : `${workspacePath}/`;
  return (git(root, ["diff", "--name-only", "--no-renames", "--diff-filter=d", "-z", base, "HEAD", "--", workspacePath === "" ? "." : workspacePath]) ?? "")
    .split("\0")
    .filter((file) => file !== "" && file.startsWith(prefix))
    .map((file) => file.slice(prefix.length));
}
