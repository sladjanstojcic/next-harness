import fs from "node:fs";
import path from "node:path";
import { withHooksFeature } from "../init/codex-user.ts";
import { readJson } from "../init/files.ts";
import { compareHooks, hooksBlock, mergeHooks, type HooksBlock } from "../init/hooks-merge.ts";
import { claudeHooks, codexHooks } from "../init/wiring.ts";
import { PARENT_FLAG } from "./relay.ts";

/** Writes the wanted entries and says how many hook entries that are not the harness's stay beside them. */
function mergeInto(file: string, wanted: HooksBlock): number {
  const current = readJson(file, file) ?? {};
  const hooks = hooksBlock.parse(current.hooks ?? {});
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ ...current, hooks: mergeHooks(hooks, wanted) }, null, 2)}\n`);
  return compareHooks(hooks, wanted).kept;
}

/**
 * Writes the hooks of a session started in the folder above the repository into that folder, where Claude Code and
 * Codex read them. They call this checkout's harness, which passes each event on to the repository it is about, so one
 * repository of the folder writes them for all. Other hooks and settings in the two files stay, and `kept` counts those hooks.
 */
export function installParentHooks(root: string): { written: string[]; kept: number } {
  const parent = path.dirname(root);
  const cli = `${path.basename(root)}/tooling/harness/cli.ts`;
  const claude = path.join(parent, ".claude/settings.json");
  const codex = path.join(parent, ".codex/hooks.json");
  const keptClaude = mergeInto(claude, claudeHooks(`node "$CLAUDE_PROJECT_DIR/${cli}" hook claude ${PARENT_FLAG}`));
  // Codex gives a hook no variable for the folder the session started in, so its command names the full path.
  const keptCodex = mergeInto(codex, codexHooks(`node "${path.join(parent, cli)}" hook codex ${PARENT_FLAG}`));
  const config = path.join(parent, ".codex/config.toml");
  const text = fs.existsSync(config) ? fs.readFileSync(config, "utf8") : "";
  if (withHooksFeature(text) !== text) fs.writeFileSync(config, withHooksFeature(text));
  return { written: [claude, codex], kept: keptClaude + keptCodex };
}
