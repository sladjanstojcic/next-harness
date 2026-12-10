import { posix } from "node:path";
import { isConfigOnly } from "../../../config.ts";
import { eslintBelowMinimum } from "../../init/peers.ts";
import { resolveHarness } from "../../path-check.ts";
import type { Finding } from "../finding.ts";

/**
 * The `eslint-version` rule: a workspace on the ESLint tool set runs at least the harness's lowest ESLint. Init only prints
 * its install line, so a project could pull the harness and stay on an ESLint older than the presets' rules and plugins
 * support.
 */
export function auditEslintVersion(root: string): Finding[] {
  return resolveHarness(root)
    .workspaces.filter((workspace) => workspace.tools === "eslint-prettier" && !isConfigOnly(root, workspace))
    .flatMap((workspace): Finding[] => {
      const below = eslintBelowMinimum(root, workspace);
      if (below === undefined) return [];
      return [
        {
          rule: "eslint-version",
          file: posix.join(workspace.path, "package.json"),
          message: `ESLint ${below.version} is older than ${below.minimum}, the oldest the harness supports. Install it: ${below.command}`,
        },
      ];
    });
}
