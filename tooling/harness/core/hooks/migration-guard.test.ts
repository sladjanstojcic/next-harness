import { afterEach, describe, expect, it, vi } from "vitest";
import { MAKERKIT_MIGRATION, makerkitRepo } from "../../testing/repos/makerkit-repo.ts";
import { PB, PB_MIGRATION, pocketbaseRepo } from "../../testing/repos/pocketbase-repo.ts";
import { doneGate } from "../gates/done-gate.ts";
import * as runner from "../gates/run-tool.ts";
import { resolveHarness } from "../path-check.ts";
import { parseEvent, type HookEvent } from "./event.ts";
import { checkGuards } from "./guards.ts";
import { handleEvent } from "./handle.ts";
import { appliedUnknown, holdsAppliedMigrations, migrationFindings, remoteApplied, taskApplied } from "./migration-guard.ts";

afterEach(() => vi.restoreAllMocks());

const NEW_MIGRATION = "apps/web/supabase/migrations/20261109120000_add_journal.sql";
const reason = (label: string): string =>
  `${MAKERKIT_MIGRATION} is in ${label} and may be applied; restore it with git checkout and add a new migration with supabase migration new <name> instead of editing it.`;
const REASON = reason("HEAD");

const fileEvent = (root: string, tool: string, file: string): HookEvent =>
  parseEvent(
    "claude",
    {
      session_id: "s",
      cwd: root,
      hook_event_name: "PreToolUse",
      tool_name: tool,
      tool_input: { file_path: file, notebook_path: file, content: "", old_string: "x", new_string: "y" },
    },
    root,
  );
const patchEvent = (root: string, body: string): HookEvent =>
  parseEvent(
    "codex",
    { session_id: "s", cwd: root, hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: `*** Begin Patch\n${body}\n*** End Patch` } },
    root,
  );
const bash = (root: string, command: string): HookEvent =>
  parseEvent("claude", { session_id: "s", cwd: root, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }, root);

describe("migration guard before a write", () => {
  it.each(["Write", "Edit", "NotebookEdit"])("denies %s on a committed migration", (tool) => {
    const { root } = makerkitRepo();
    expect(checkGuards(fileEvent(root, tool, MAKERKIT_MIGRATION), root)).toEqual({ guard: "migration-applied", reason: REASON });
  });

  it.each([
    ["an update", `*** Update File: ${MAKERKIT_MIGRATION}\n@@\n-create\n+alter`],
    ["a delete", `*** Delete File: ${MAKERKIT_MIGRATION}`],
    ["a move", `*** Update File: ${MAKERKIT_MIGRATION}\n*** Move to: ${NEW_MIGRATION}\n@@\n-create\n+create`],
  ])("denies %s through apply_patch", (_name, body) => {
    const { root } = makerkitRepo();
    expect(checkGuards(patchEvent(root, body), root)?.guard).toBe("migration-applied");
  });

  it("allows a new migration by Write and by apply_patch", () => {
    const { root } = makerkitRepo();
    expect(checkGuards(fileEvent(root, "Write", NEW_MIGRATION), root)).toBeNull();
    expect(checkGuards(patchEvent(root, `*** Add File: ${NEW_MIGRATION}\n+create table journal ();`), root)).toBeNull();
  });

  it("allows edits to a migration not yet committed", () => {
    const { root, write } = makerkitRepo();
    write(NEW_MIGRATION, "create table journal ();\n");
    expect(checkGuards(fileEvent(root, "Edit", NEW_MIGRATION), root)).toBeNull();
  });

  it("judges kit-owned migrations too: the guard ignores path classes", () => {
    const { root } = makerkitRepo({
      "harness.config.ts": `export default { workspaces: [{ path: "apps/web/supabase", shape: "supabase" }], owned: ["src/"], root: { entries: ["apps", "packages"] } };\n`,
    });
    expect(checkGuards(fileEvent(root, "Edit", MAKERKIT_MIGRATION), root)?.guard).toBe("migration-applied");
  });

  it("leaves migrations alone without a supabase workspace", () => {
    const { root } = makerkitRepo({
      "harness.config.ts": `export default { workspaces: [{ path: "apps/web", shape: "makerkit-app" }], root: { entries: ["apps", "packages"] } };\n`,
    });
    expect(checkGuards(fileEvent(root, "Edit", MAKERKIT_MIGRATION), root)).toBeNull();
  });
});

describe("migration guard after a shell command", () => {
  async function afterShell(
    change: (repo: ReturnType<typeof makerkitRepo>) => void,
    command: string,
    before: (repo: ReturnType<typeof makerkitRepo>) => void = () => undefined,
  ) {
    const repo = makerkitRepo();
    await handleEvent(parseEvent("claude", { session_id: "s", cwd: repo.root, hook_event_name: "UserPromptSubmit", prompt: "go" }, repo.root), repo.root);
    before(repo);
    const event = bash(repo.root, command);
    expect(await handleEvent(event, repo.root)).toEqual({ kind: "allow" });
    change(repo);
    return handleEvent({ ...event, event: "post-tool" }, repo.root);
  }

  it.each<[string, (repo: ReturnType<typeof makerkitRepo>) => void]>([
    ["sed -i", (repo) => repo.write(MAKERKIT_MIGRATION, "alter table public.accounts add column x int;\n")],
    ["rm", (repo) => repo.remove(MAKERKIT_MIGRATION)],
    [
      "mv",
      (repo) => {
        repo.write(NEW_MIGRATION, repo.read(MAKERKIT_MIGRATION));
        repo.remove(MAKERKIT_MIGRATION);
      },
    ],
  ])("blocks a committed migration changed by %s", async (command, change) => {
    const outcome = await afterShell(change, `${command} ${MAKERKIT_MIGRATION}`);
    expect(outcome).toMatchObject({
      kind: "block",
      findings: [{ rule: "migration-applied", file: MAKERKIT_MIGRATION, message: reason("the tree this task started from") }],
    });
  });

  it.each<[string, (repo: ReturnType<typeof makerkitRepo>) => void]>([
    [
      "sed -i x && git add -A && git commit -m x",
      (repo) => {
        repo.write(MAKERKIT_MIGRATION, "alter table public.accounts add column x int;\n");
        repo.git("add", "-A");
        repo.git("commit", "-q", "-m", "x");
      },
    ],
    [
      "sed -i x && git commit -a --amend --no-edit",
      (repo) => {
        repo.write(MAKERKIT_MIGRATION, "alter table public.accounts add column x int;\n");
        repo.git("commit", "-q", "-a", "--amend", "--no-edit");
      },
    ],
    [
      "git rm x && git commit -m x",
      (repo) => {
        repo.git("rm", "-q", MAKERKIT_MIGRATION);
        repo.git("commit", "-q", "-m", "x");
      },
    ],
  ])("blocks a migration edit committed in the same command: %s", async (command, change) => {
    const outcome = await afterShell(change, command);
    expect(outcome).toMatchObject({ kind: "block", findings: [{ rule: "migration-applied", file: MAKERKIT_MIGRATION }] });
  });

  it("allows a shell edit of a migration written this turn and never committed", async () => {
    const outcome = await afterShell(
      (repo) => repo.write(NEW_MIGRATION, "create table journal (id int);\n"),
      "sed -i x",
      (repo) => repo.write(NEW_MIGRATION, "create table journal ();\n"),
    );
    expect(outcome).toEqual({ kind: "allow" });
  });

  it("allows a new migration and a reverted edit", async () => {
    expect(await afterShell((repo) => repo.write(NEW_MIGRATION, "create table journal ();\n"), "touch x")).toEqual({ kind: "allow" });
    const reverted = await afterShell((repo) => {
      const text = repo.read(MAKERKIT_MIGRATION);
      repo.write(MAKERKIT_MIGRATION, "changed\n");
      repo.write(MAKERKIT_MIGRATION, text);
    }, "touch x");
    expect(reverted).toEqual({ kind: "allow" });
  });
});

describe("migration guard in the Done gate", () => {
  it("blocks a changed committed migration whatever its class", async () => {
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const { root, write } = makerkitRepo({
      "harness.config.ts": `export default { workspaces: [{ path: "apps/web/supabase", shape: "supabase" }], owned: ["src/"], root: { entries: ["apps", "packages"] } };\n`,
    });
    write(MAKERKIT_MIGRATION, "drop table public.accounts;\n");
    write(NEW_MIGRATION, "create table journal ();\n");
    const result = await doneGate(root, [MAKERKIT_MIGRATION, NEW_MIGRATION]);
    const migrations = result.findings.filter((finding) => finding.rule === "migration-applied");
    expect(migrations).toEqual([{ rule: "migration-applied", file: MAKERKIT_MIGRATION, message: REASON }]);
    expect(result.passed).toBe(false);
  });
});

describe("migration guard in a pocketbase workspace", () => {
  const PB_REASON = `${PB_MIGRATION} is in HEAD and may be applied; restore it with git checkout and add a new migration file in pb_migrations/ instead of editing it.`;

  it("denies a write to a committed pb_migrations file with PocketBase advice", () => {
    const { root } = pocketbaseRepo();
    const verdict = checkGuards(fileEvent(root, "Write", PB_MIGRATION), root);
    expect(verdict).toEqual({ guard: "migration-applied", reason: PB_REASON });
    expect(verdict?.reason).not.toContain("supabase");
  });

  it("allows a new pb_migrations file", () => {
    const { root } = pocketbaseRepo();
    expect(checkGuards(fileEvent(root, "Write", `${PB}/pb_migrations/002_second.ts`), root)).toBeNull();
  });

  it("reports a committed migration moved away and nothing for its new name", () => {
    const { root, git } = pocketbaseRepo();
    const renamed = `${PB}/pb_migrations/001_renamed.ts`;
    git("mv", PB_MIGRATION, renamed);
    const findings = migrationFindings(root, resolveHarness(root), [PB_MIGRATION, renamed], () => taskApplied(root, null));
    expect(findings).toEqual([{ rule: "migration-applied", file: PB_MIGRATION, message: PB_REASON }]);
  });
});

describe("applied migrations in CI", () => {
  const SUPABASE = "apps/web/supabase";

  it("counts HEAD as applied without a remote", () => {
    const { root } = makerkitRepo();
    const applied = () => remoteApplied(root);
    expect(applied()).toEqual({ trees: ["HEAD"], label: "HEAD" });
    expect(holdsAppliedMigrations(root, resolveHarness(root), SUPABASE, applied)).toBe(true);
    expect(appliedUnknown(resolveHarness(root), SUPABASE, applied)).toBeUndefined();
  });

  it("counts the remote branch as applied when the checkout holds it", () => {
    const { root, git } = makerkitRepo();
    git("remote", "add", "origin", "https://example.test/repo.git");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    expect(remoteApplied(root).trees).toHaveLength(1);
    expect(holdsAppliedMigrations(root, resolveHarness(root), SUPABASE, () => remoteApplied(root))).toBe(true);
  });

  it("judges every migration in full when the remote's branches were not fetched", () => {
    const { root, git } = makerkitRepo();
    git("remote", "add", "origin", "https://example.test/repo.git");
    const harness = resolveHarness(root);
    const applied = () => remoteApplied(root);
    expect(applied()).toEqual({ trees: [], label: "" });
    expect(holdsAppliedMigrations(root, harness, SUPABASE, applied)).toBe(false);
    expect(appliedUnknown(harness, SUPABASE, applied)).toContain("judged in full");
  });

  it("asks nothing of a workspace without migrations", () => {
    const { root } = makerkitRepo();
    const harness = resolveHarness(root);
    expect(holdsAppliedMigrations(root, harness, "apps/web", () => remoteApplied(root))).toBe(false);
    expect(appliedUnknown(harness, "apps/web", () => ({ trees: [], label: "" }))).toBeUndefined();
  });
});
