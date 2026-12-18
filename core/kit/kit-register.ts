import fs from "node:fs";
import path from "node:path";
import { CONFIG_FILE } from "../../config.ts";
import type { Finding } from "../audit/finding.ts";
import type { Harness } from "../path-check.ts";
import { git } from "../state/applied-refs.ts";
import { isKitCode } from "./kit-code.ts";
import { kitBase } from "./kit-shell.ts";

const RULE = "kit-changes";

/** The files the register's table names: a row whose first cell is a path in backticks. */
function registered(text: string): Set<string> {
  const rows = text.split("\n").map((line) => /^\|\s*`([^`]+)`\s*\|/.exec(line)?.[1]);
  return new Set(rows.filter((file) => file !== undefined));
}

/**
 * Every kit file outside `kit.free` that differs from the kit's version, the merge base with `kit.ref`, has a row in the
 * `kit.changes` register, and the register has no row for a file that no longer differs.
 */
export function kitRegisterFindings(root: string, harness: Harness): Finding[] {
  const { kit } = harness.config;
  if (kit === undefined) return [];
  const finding = (file: string, message: string): Finding => ({ rule: RULE, file, message });
  const base = kitBase(root, kit.ref);
  if (base === undefined) {
    return [
      finding(
        CONFIG_FILE,
        `\`kit.ref\` ${kit.ref} shares no commit with HEAD in this clone, so the kit changes in ${kit.changes} cannot be checked. Fetch the kit's remote, such as \`git fetch upstream\`.`,
      ),
    ];
  }
  const register = path.join(root, kit.changes);
  if (!fs.existsSync(register)) return [finding(kit.changes, `${kit.changes}, the register of kit changes that \`kit.changes\` names, is missing.`)];
  const rows = registered(fs.readFileSync(register, "utf8"));
  const differing = (git(root, ["diff", "--name-only", "--no-renames", "-z", base, "--"]) ?? "").split("\0").filter(Boolean);
  const missing = differing.filter((file) => isKitCode(file, harness) && !rows.has(file));
  const stale = [...rows].filter((file) => !differing.includes(file));
  return [
    ...missing.map((file) =>
      finding(
        file,
        `${file} differs from the kit's version (${kit.ref}) and has no row in ${kit.changes}. Add one: what you changed, why, and what to do on the next kit merge.`,
      ),
    ),
    ...stale.map((file) =>
      finding(kit.changes, `${kit.changes} has a row for ${file}, which no longer differs from the kit's version (${kit.ref}). Remove the row.`),
    ),
  ];
}
