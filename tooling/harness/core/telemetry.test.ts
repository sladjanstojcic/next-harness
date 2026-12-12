import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { HookEvent } from "./hooks/event.ts";
import type { Outcome } from "./hooks/respond.ts";
import { stateDir } from "./state/state-file.ts";
import { markFalseBlock, readBlocks, recordBlock, summarizeBlocks } from "./telemetry.ts";
import { makeRepo } from "../testing/temp-repo.ts";

const at = new Date("2026-11-09T10:00:00.000Z");
const event = (root: string, name: HookEvent["event"] = "pre-tool"): HookEvent => ({
  client: "claude",
  event: name,
  sessionId: "s1",
  cwd: root,
  paths: [],
  writePaths: [],
});

describe("block telemetry", () => {
  it("records denials and blocks with their rules and files, never allows", () => {
    const { root } = makeRepo();
    expect(recordBlock(root, event(root), { kind: "allow" }, at)).toBeNull();
    const denied = recordBlock(root, event(root), { kind: "deny", reason: "src-shape: put it in a module", guard: "structure-write" }, at);
    const blocked = recordBlock(
      root,
      event(root, "stop"),
      {
        kind: "block",
        reason: "report",
        findings: [
          { rule: "max-lines", file: "src/modules/a/components/x.ts", message: "too long" },
          { rule: "tsc-failed", file: "", message: "tsc" },
        ],
      },
      at,
    );
    expect(denied).toMatch(/^[0-9a-f]{6}$/);
    expect(readBlocks(root)).toEqual([
      expect.objectContaining({
        id: denied,
        event: "pre-tool",
        kind: "deny",
        rules: ["structure-write"],
        files: [],
        text: "src-shape: put it in a module",
        falseBlock: null,
      }),
      expect.objectContaining({ id: blocked, event: "stop", kind: "block", rules: ["max-lines", "tsc-failed"], files: ["src/modules/a/components/x.ts"] }),
    ]);
  });

  it("marks a false block by id and ignores unknown ids and corrupt lines", () => {
    const { root } = makeRepo();
    const id = recordBlock(root, event(root), { kind: "deny", reason: "no", guard: "env-file-write" }, at);
    fs.appendFileSync(path.join(stateDir(root), "blocks.jsonl"), '{not json\n{"type":"other"}\n');
    expect(markFalseBlock(root, "nope", "unknown", at)).toBe(false);
    expect(markFalseBlock(root, id ?? "", "the file was .env.example.local, which is documentation", at)).toBe(true);
    expect(readBlocks(root)).toEqual([
      expect.objectContaining({ id, falseBlock: { at: at.toISOString(), note: "the file was .env.example.local, which is documentation" } }),
    ]);
  });

  it("summarizes blocks per rule with the false count and lists the recent ones", () => {
    const { root } = makeRepo();
    expect(summarizeBlocks(root)).toBe("No blocks recorded yet.");
    for (let index = 0; index < 3; index += 1) recordBlock(root, event(root), { kind: "deny", reason: "no", guard: "structure-write" }, at);
    const marked = recordBlock(
      root,
      event(root, "post-tool"),
      { kind: "block", reason: "r", findings: [{ rule: "thin-page", file: "src/app/page.tsx", message: "m" }] },
      at,
    );
    markFalseBlock(root, marked ?? "", "generated page", at);
    const summary = summarizeBlocks(root, 2);
    expect(summary).toContain("     3      0       -      -      -  structure-write");
    expect(summary).toContain("     1      1       0      0      1  thin-page");
    expect(summary).toContain("Last 2 of 4");
    expect(summary).toContain(`${marked ?? ""}  ${at.toISOString()}  claude/post-tool  block  thin-page  src/app/page.tsx  FALSE: generated page`);
  });

  describe("cleared blocks", () => {
    const later = (seconds: number): Date => new Date(at.getTime() + seconds * 1_000);
    const inSession = (root: string, name: HookEvent["event"], sessionId: string, paths: string[] = []): HookEvent => ({
      ...event(root, name),
      sessionId,
      paths,
      writePaths: paths,
    });
    const lintBlock = (file: string): Outcome => ({ kind: "block", reason: "r", findings: [{ rule: "max-lines", file, message: "m" }] });
    const log = (root: string): unknown[] =>
      fs
        .readFileSync(path.join(stateDir(root), "blocks.jsonl"), "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as unknown);
    const clearedRecords = (root: string): unknown[] => log(root).filter((value) => (value as { type: string }).type === "cleared");

    it("clears a post-tool block when a later write of the same file passes", () => {
      const { root } = makeRepo();
      const id = recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), lintBlock("src/a.ts"), at);
      expect(log(root)[0]).toMatchObject({ type: "block", tracked: true });
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), { kind: "allow" }, later(10));
      expect(clearedRecords(root)).toEqual([{ type: "cleared", id, at: later(10).toISOString(), by: "post-tool" }]);
    });

    it("clears every open block of the session when the Done gate passes", () => {
      const { root } = makeRepo();
      const edit = recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), lintBlock("src/a.ts"), at);
      const gate = recordBlock(root, inSession(root, "stop", "S"), lintBlock("src/b.ts"), at);
      recordBlock(root, inSession(root, "stop", "S"), { kind: "allow" }, later(60));
      expect(clearedRecords(root)).toEqual([expect.objectContaining({ id: edit, by: "stop" }), expect.objectContaining({ id: gate, by: "stop" })]);
    });

    it("leaves another session's block open", () => {
      const { root } = makeRepo();
      recordBlock(root, inSession(root, "post-tool", "T", ["src/a.ts"]), lintBlock("src/a.ts"), at);
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), { kind: "allow" }, later(5));
      recordBlock(root, inSession(root, "stop", "S"), { kind: "allow" }, later(6));
      expect(clearedRecords(root)).toEqual([]);
    });

    it("leaves a block open when the file is not touched again and the session never passes the gate", () => {
      const { root } = makeRepo();
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), lintBlock("src/a.ts"), at);
      recordBlock(root, inSession(root, "post-tool", "S", ["src/b.ts"]), { kind: "allow" }, later(5));
      recordBlock(root, inSession(root, "post-tool", "S"), { kind: "allow" }, later(6));
      expect(clearedRecords(root)).toEqual([]);
      expect(summarizeBlocks(root)).toContain("     1      0       0      0      1  max-lines");
    });

    it("does not clear on allow-unresolved", () => {
      const { root } = makeRepo();
      const edit = recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), lintBlock("src/a.ts"), at);
      const denial = recordBlock(root, inSession(root, "pre-tool", "S", ["src/a.ts"]), { kind: "deny", reason: "no", guard: "structure-write" }, at);
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), { kind: "allow-unresolved" }, later(5));
      recordBlock(root, inSession(root, "stop", "S"), { kind: "allow-unresolved" }, later(6));
      expect(clearedRecords(root)).toEqual([]);
      recordBlock(root, inSession(root, "stop", "S"), { kind: "allow" }, later(7));
      const ids = clearedRecords(root).map((value) => (value as { id: string }).id);
      expect(ids).toContain(edit);
      expect(ids).not.toContain(denial);
      expect(summarizeBlocks(root)).toContain("     1      0       -      -      -  structure-write");
    });

    it("reads an old log", () => {
      const { root } = makeRepo();
      const old = { type: "block", id: "abc123", at: at.toISOString(), session: "S", client: "claude", event: "post-tool", kind: "block" };
      fs.appendFileSync(
        path.join(stateDir(root), "blocks.jsonl"),
        `${JSON.stringify({ ...old, rules: ["max-lines"], files: ["src/a.ts"], text: "t" })}\n${JSON.stringify({ type: "false-block", id: "abc123", at: at.toISOString(), note: "n" })}\n`,
      );
      recordBlock(root, inSession(root, "stop", "S"), { kind: "allow" }, later(5));
      expect(readBlocks(root)).toEqual([expect.objectContaining({ id: "abc123", falseBlock: { at: at.toISOString(), note: "n" }, cleared: null })]);
      expect(summarizeBlocks(root)).toContain("     1      1       -      -      -  max-lines");
    });

    it("leaves a Done-gate block to the gate when a later write touches one of its files", () => {
      const { root } = makeRepo();
      recordBlock(root, inSession(root, "stop", "S"), lintBlock("src/a.ts"), at);
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), { kind: "allow" }, later(5));
      expect(clearedRecords(root)).toEqual([]);
    });

    it("clears a block once", () => {
      const { root } = makeRepo();
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), lintBlock("src/a.ts"), at);
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), { kind: "allow" }, later(5));
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), { kind: "allow" }, later(9));
      recordBlock(root, inSession(root, "stop", "S"), { kind: "allow" }, later(20));
      expect(clearedRecords(root)).toHaveLength(1);
    });

    it("splits the report by time", () => {
      const { root } = makeRepo();
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), lintBlock("src/a.ts"), at);
      recordBlock(
        root,
        inSession(root, "post-tool", "S", ["src/b.ts"]),
        { kind: "block", reason: "r", findings: [{ rule: "max-depth", file: "src/b.ts", message: "m" }] },
        at,
      );
      recordBlock(root, inSession(root, "post-tool", "S", ["src/a.ts"]), { kind: "allow" }, later(30));
      recordBlock(root, inSession(root, "post-tool", "S", ["src/b.ts"]), { kind: "allow" }, later(300));
      const summary = summarizeBlocks(root);
      expect(summary).toContain("     1      0       1      0      0  max-lines");
      expect(summary).toContain("     1      0       0      1      0  max-depth");
      expect(summary).toContain("<1min: a later write of the same file cleared it within 60 s");
    });
  });
});
