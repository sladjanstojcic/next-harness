import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { HookEvent } from "./hooks/event.ts";
import type { Outcome } from "./hooks/respond.ts";
import { stateDir } from "./state/state-file.ts";

const LOG = "blocks.jsonl";
const block = z.object({
  type: z.literal("block"),
  id: z.string(),
  at: z.string(),
  session: z.string(),
  client: z.string(),
  event: z.string(),
  kind: z.string(),
  rules: z.array(z.string()),
  files: z.array(z.string()),
  text: z.string(),
  tracked: z.literal(true).optional(),
});
const falseMark = z.object({ type: z.literal("false-block"), id: z.string(), at: z.string(), note: z.string() });
const clearedMark = z.object({ type: z.literal("cleared"), id: z.string(), at: z.string(), by: z.enum(["post-tool", "stop"]) });
const entry = z.union([block, falseMark, clearedMark]);
type BlockRecord = z.infer<typeof block>;
type Cleared = z.infer<typeof clearedMark>;
export interface BlockSummary extends BlockRecord {
  falseBlock: { at: string; note: string } | null;
  cleared: { at: string; by: Cleared["by"] } | null;
}
const SOON_MS = 60_000;

function logFile(root: string): string {
  return path.join(stateDir(root), LOG);
}

function append(root: string, value: BlockRecord | z.infer<typeof falseMark> | Cleared): void {
  fs.appendFileSync(logFile(root), `${JSON.stringify(value)}\n`);
}

/** Every denial and block is kept under .git/harness/, so wrong blocks can be counted and marked. An allowed call is recorded only as the clearing of a block. */
export function recordBlock(root: string, event: HookEvent, outcome: Outcome, now = new Date()): string | null {
  if (outcome.kind === "allow") {
    clearBlocks(root, event, now);
    return null;
  }
  const findings = outcome.findings ?? [];
  const rules = outcome.guard !== undefined ? [outcome.guard] : [...new Set(findings.map((finding) => finding.rule))];
  const files = [...new Set(findings.map((finding) => finding.file).filter((file) => file !== ""))];
  const id = randomBytes(3).toString("hex");
  append(root, {
    type: "block",
    id,
    at: now.toISOString(),
    session: event.sessionId,
    client: event.client,
    event: event.event,
    kind: outcome.kind,
    rules,
    files,
    text: (outcome.reason ?? outcome.message ?? "").slice(0, 2_000),
    tracked: true,
  });
  return id;
}

/** A later allowed write of a blocked file, or a passing Done gate, clears the session's open blocks once. A denial is never cleared: it stopped the call before anything was written. */
function clearBlocks(root: string, event: HookEvent, now: Date): void {
  const by = event.event;
  if (by !== "post-tool" && by !== "stop") return;
  if (by === "post-tool" && event.paths.length === 0) return;
  for (const record of readBlocks(root)) {
    if (record.tracked !== true || record.cleared !== null || record.session !== event.sessionId || record.event === "pre-tool") continue;
    if (by === "post-tool" && (record.event !== "post-tool" || !record.files.some((file) => event.paths.includes(file)))) continue;
    append(root, { type: "cleared", id: record.id, at: now.toISOString(), by });
  }
}

export function readBlocks(root: string): BlockSummary[] {
  const file = logFile(root);
  if (!fs.existsSync(file)) return [];
  const records = new Map<string, BlockSummary>();
  for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
    if (raw === "") continue;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      // a line cut short by an interrupted write is skipped
      continue;
    }
    const parsed = entry.safeParse(value);
    if (!parsed.success) continue;
    const data = parsed.data;
    if (data.type === "block") {
      records.set(data.id, { ...data, falseBlock: null, cleared: null });
      continue;
    }
    const target = records.get(data.id);
    if (!target) continue;
    if (data.type === "cleared") target.cleared ??= { at: data.at, by: data.by };
    else target.falseBlock = { at: data.at, note: data.note };
  }
  return [...records.values()];
}

/** The user's judgement, recorded next to the block it corrects. Returns false when the id is unknown. */
export function markFalseBlock(root: string, id: string, note: string, now = new Date()): boolean {
  if (!readBlocks(root).some((record) => record.id === id)) return false;
  append(root, { type: "false-block", id, at: now.toISOString(), note });
  return true;
}

interface RuleRow {
  blocks: number;
  falseBlocks: number;
  soon: number;
  later: number;
  open: number;
}

function clearedColumn(record: BlockSummary): "soon" | "later" | "open" {
  if (record.cleared === null) return "open";
  const waited = Date.parse(record.cleared.at) - Date.parse(record.at);
  return record.cleared.by === "post-tool" && waited <= SOON_MS ? "soon" : "later";
}

function ruleLine(rule: string, row: RuleRow): string {
  const tracked = row.soon + row.later + row.open > 0;
  const [soon = "-", later = "-", open = "-"] = [row.soon, row.later, row.open].map((count) => (tracked ? String(count) : "-"));
  return `${String(row.blocks).padStart(6)} ${String(row.falseBlocks).padStart(6)} ${soon.padStart(7)} ${later.padStart(6)} ${open.padStart(6)}  ${rule}`;
}

export function summarizeBlocks(root: string, last = 20): string {
  const blocks = readBlocks(root);
  if (blocks.length === 0) return "No blocks recorded yet.";
  const byRule = new Map<string, RuleRow>();
  for (const record of blocks) {
    for (const rule of record.rules.length > 0 ? record.rules : ["(unknown)"]) {
      const row = byRule.get(rule) ?? { blocks: 0, falseBlocks: 0, soon: 0, later: 0, open: 0 };
      row.blocks += 1;
      if (record.falseBlock) row.falseBlocks += 1;
      if (record.tracked === true && record.event !== "pre-tool") row[clearedColumn(record)] += 1;
      byRule.set(rule, row);
    }
  }
  const table = [...byRule.entries()].sort((left, right) => right[1].blocks - left[1].blocks).map(([rule, row]) => ruleLine(rule, row));
  const recent = blocks
    .slice(-last)
    .map(
      (record) =>
        `${record.id}  ${record.at}  ${record.client}/${record.event}  ${record.kind}  ${record.rules.join(",")}  ${record.files.join(",")}${record.falseBlock ? `  FALSE: ${record.falseBlock.note}` : ""}`,
    );
  return [
    "<1min: a later write of the same file cleared it within 60 s; later: a later write or the Done gate; open: never cleared; -: denials and older blocks",
    "blocks  false   <1min  later   open  rule",
    ...table,
    "",
    `Last ${String(recent.length)} of ${String(blocks.length)}. Mark a wrong one: pnpm harness:blocks --false <id> "why"`,
    ...recent,
  ].join("\n");
}
