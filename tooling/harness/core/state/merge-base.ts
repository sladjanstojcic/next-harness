import { git, remoteDefault } from "./applied-refs.ts";

/** The merge base of HEAD with the remote default branch; null without that branch or when a shallow checkout lacks the common commit. */
export function mergeBase(root: string): string | null {
  const remote = remoteDefault(root);
  return remote === undefined ? null : git(root, ["merge-base", "HEAD", remote.commit]);
}
