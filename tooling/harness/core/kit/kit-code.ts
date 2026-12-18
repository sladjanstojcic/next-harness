import { CONFIG_FILE } from "../../config.ts";
import type { Harness } from "../path-check.ts";
import { isKitFile } from "../upstream.ts";

const TOKENS: Record<string, string> = { "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*" };

/**
 * A `kit.free` glob as a regular expression: `**` crosses folders, `*` stays in one, and every other character is
 * literal, so a route segment such as `[locale]` and a dot folder match as written.
 */
function globRegex(glob: string): RegExp {
  const parts = glob.split(/(\*\*\/|\*\*|\*)/);
  const source = parts.map((part, index) => (index % 2 === 1 ? TOKENS[part] : part.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`))).join("");
  return new RegExp(`^${source}$`);
}

/** A kit path matching a `kit.free` glob and no `!` glob: it changes without the owner's approval. */
export function isKitFree(file: string, free: readonly string[]): boolean {
  const matches = (glob: string): boolean => globRegex(glob).test(file);
  const excluded = free.some((glob) => glob.startsWith("!") && matches(glob.slice(1)));
  return !excluded && free.some((glob) => !glob.startsWith("!") && matches(glob));
}

/** A kit file outside `kit.free`, whose change the owner approves; false without a `kit` setting or an upstream list. */
export function isKitCode(file: string, harness: Harness): boolean {
  const { kit, owned } = harness.config;
  return kit !== undefined && harness.upstream !== undefined && isKitFile(file, harness.upstream, owned) && !isKitFree(file, kit.free);
}

/** Why a write to the kit's code waits for the owner, or undefined when none of the paths is kit code. */
export function kitAskReason(harness: Harness, paths: readonly string[]): string | undefined {
  const files = paths.filter((file) => isKitCode(file, harness));
  if (files.length === 0 || harness.config.kit === undefined) return undefined;
  return `This changes the kit's code: ${files.join(", ")}. It is outside \`kit.free\` in ${CONFIG_FILE}, so the owner approves each change. After it, record the change in ${harness.config.kit.changes}.`;
}
