import path from "node:path";
import type { Finding } from "../audit/finding.ts";
import { matchesCommit, newCommitChanges, type ShellBefore } from "../lock.ts";
import type { Harness } from "../path-check.ts";
import { git } from "../state/applied-refs.ts";
import { isKitCode } from "./kit-code.ts";

/** The commit the kit's files were last taken from, where HEAD and the kit's ref meet; undefined without one. */
export const kitBase = (root: string, ref: string): string | undefined => git(root, ["merge-base", "HEAD", ref]) ?? undefined;

/**
 * After one shell command, the kit code it changed: a file that differed from the HEAD before it no longer equal to
 * HEAD (an uncommitted edit), or changed by a commit the command made. A file restored to the kit's version, a
 * checkout, merge or pull onto commits that already existed, and the lockfile an install rewrites pass.
 */
export function kitShellFindings(root: string, harness: Harness, changed: readonly string[], before: ShellBefore | undefined): Finding[] {
  const { kit } = harness.config;
  if (kit === undefined) return [];
  const base = kitBase(root, kit.ref);
  return changed
    .filter((file) => path.posix.basename(file) !== "pnpm-lock.yaml" && isKitCode(file, harness))
    .filter((file) => !matchesCommit(root, file, before?.head ?? "HEAD") && (base === undefined || !matchesCommit(root, file, base)))
    .filter((file) => !matchesCommit(root, file, "HEAD") || (before !== undefined && newCommitChanges(root, file, before)))
    .map((file): Finding => ({
      rule: "kit-change",
      file,
      message: `${file} is the kit's code, outside \`kit.free\`, and a shell command changed it. Undo that change (an uncommitted one with \`git checkout -- ${file}\`) and make it with Edit or Write, so the owner is asked to approve it.`,
    }));
}
