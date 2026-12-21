import { describe, expect, it } from "vitest";
import { parseEvent } from "../../core/hooks/event.ts";
import { checkGuards } from "../../core/hooks/guards.ts";
import { migrationFindings, taskApplied } from "../../core/hooks/migration-guard.ts";
import { checkPath, resolveHarness } from "../../core/path-check.ts";
import { makeRepo } from "../../testing/temp-repo.ts";

const APPLIED = "apps/api/drizzle/0000_create_notes.sql";
const CONFIG = `export default {
  workspaces: [
    { path: "apps/api", shape: "node-service" },
    { path: "apps/api/drizzle", shape: "drizzle" },
  ],
  root: { entries: ["apps"] },
};
`;

const drizzleRepo = () =>
  makeRepo({
    "harness.config.ts": CONFIG,
    [APPLIED]: "CREATE TABLE notes (id serial PRIMARY KEY);\n",
    "apps/api/drizzle/meta/_journal.json": "{}\n",
    "apps/api/drizzle/meta/0000_snapshot.json": "{}\n",
  });

const write = (root: string, file: string) =>
  checkGuards(
    parseEvent("claude", { session_id: "s", cwd: root, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: file, content: "" } }, root),
    root,
  );

describe("drizzle shape", () => {
  const harness = resolveHarness(makeRepo({ "harness.config.ts": CONFIG }).root);
  const verdict = (file: string) => checkPath(`apps/api/drizzle/${file}`, harness);

  it.each([
    "0000_create_notes.sql",
    "0002_memory-bytes.sql",
    "20240627123900_add_tags.sql",
    "1719481298_add_tags.sql",
    "meta/_journal.json",
    "meta/0000_snapshot.json",
    "meta/.gitkeep",
    "README.md",
  ])("accepts %s", (file) => {
    expect(verdict(file)).toEqual({ ok: true });
  });

  it.each([
    ["schema.ts", "unknown-root"],
    ["create_notes.sql", "unknown-root"],
    ["0000_Create_Notes.sql", "unknown-root"],
    ["seeds/users.sql", "unknown-root"],
    ["meta/notes.json", "module-shape"],
    ["meta/old/0000_snapshot.json", "module-shape"],
  ])("denies %s as %s", (file, rule) => {
    const result = verdict(file);
    expect(result.ok ? null : result.rule).toBe(rule);
    expect(result.ok ? "" : result.reason).toContain("(Drizzle layout)");
  });

  it("lets drizzle.config.ts sit at the top of the app beside it", () => {
    expect(checkPath("apps/api/drizzle.config.ts", harness)).toEqual({ ok: true });
  });
});

describe("migration guard in a drizzle workspace", () => {
  it("denies a write to a committed migration with Drizzle advice", () => {
    const { root } = drizzleRepo();
    expect(write(root, APPLIED)).toEqual({
      guard: "migration-applied",
      reason: `${APPLIED} is in HEAD and may be applied; restore it with git checkout and add a new migration with drizzle-kit generate instead of editing it.`,
    });
  });

  it("allows a new migration and the journal and snapshots drizzle-kit rewrites", () => {
    const { root } = drizzleRepo();
    expect(write(root, "apps/api/drizzle/0001_add_tags.sql")).toBeNull();
    expect(write(root, "apps/api/drizzle/meta/_journal.json")).toBeNull();
    expect(write(root, "apps/api/drizzle/meta/0000_snapshot.json")).toBeNull();
  });

  it("reports a committed migration changed by shell, and not the journal", () => {
    const repo = drizzleRepo();
    repo.write(APPLIED, "DROP TABLE notes;\n");
    repo.write("apps/api/drizzle/meta/_journal.json", '{ "entries": [] }\n');
    const changed = [APPLIED, "apps/api/drizzle/meta/_journal.json"];
    const findings = migrationFindings(repo.root, resolveHarness(repo.root), changed, () => taskApplied(repo.root, null));
    expect(findings.map(({ file }) => file)).toEqual([APPLIED]);
  });
});
