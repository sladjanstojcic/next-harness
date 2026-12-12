import fs from "node:fs";
import path from "node:path";
import type { Finding } from "../../audit/finding.ts";
import { blockIn, blockOnTop, harnessBlock, sameBlock } from "./agents-block.ts";

const AGENTS = "AGENTS.md";
const MESSAGE =
  "The harness rules in AGENTS.md are missing, out of date or below other text. Run: node tooling/harness/cli.ts init, then commit only AGENTS.md and CLAUDE.md; any other step init prints is the user's.";

/** An agent reads the rules from AGENTS.md: a missing, broken or stale block means it works from rules the guards no longer hold, and one below other text is cut first at Codex's 32 KiB. */
export function auditAgentsBlock(root: string): Finding[] {
  const file = path.join(root, AGENTS);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    // a missing or unreadable AGENTS.md is the finding itself
    return [{ rule: "agents-block", file: AGENTS, message: MESSAGE }];
  }
  const range = blockIn(text);
  if (typeof range !== "string" && blockOnTop(text, range) && sameBlock(text.slice(range.start, range.end), harnessBlock(root))) return [];
  return [{ rule: "agents-block", file: AGENTS, message: MESSAGE }];
}
