import { describe, expect, it } from "vitest";
import { loadConfig } from "../config.ts";
import { formatFindings } from "./audit/finding.ts";
import { isLocked, lock, lockFindings, lockReason, shellLockFindings, unlock, unlocked } from "./lock.ts";
import { makeRepo } from "../testing/temp-repo.ts";

const hour = 3_600_000;

describe("harness lock", () => {
  it.each([
    "tooling/harness/structure.ts",
    "tooling/harness/hooks/guards.ts",
    ".claude/settings.json",
    ".codex/hooks.json",
    ".codex/config.toml",
    ".githooks/pre-push",
    ".github/workflows/check.yml",
    "tsconfig.json",
    "eslint.config.ts",
    "vitest.config.ts",
    ".dependency-cruiser.json",
  ])("locks %s", (file) => {
    expect(isLocked(file)).toBe(true);
  });

  it.each([
    "src/modules/a/index.ts",
    "src/app/page.tsx",
    "tooling/other.ts",
    ".claude/settings.local.json",
    "docs/review-rubric.md",
    "scripts/rename.ts",
    ".env.example",
    "DESIGN_RULES.md",
    "docs/DESIGN_RULES.md",
  ])("leaves %s open", (file) => {
    expect(isLocked(file)).toBe(false);
  });

  it("locks a /* workspace's tool configs in each package only, not deeper, in a dot folder or outside it", () => {
    const config = { workspaces: [{ path: "packages/*", shape: "next-modules" as const }] };
    const files = ["packages/a/eslint.config.ts", "packages/a/b/eslint.config.ts", "packages/.cache/eslint.config.ts", "apps/a/eslint.config.ts"];
    expect(files.map((file) => isLocked(file, config))).toEqual([true, false, false, false]);
  });

  it("unlocks for four hours from the given time, then locks again", () => {
    const { root } = makeRepo();
    expect(unlocked(root, 1_000)).toBe(false);
    expect(unlock(root, 1_000)).toBe(1_000 + 4 * hour);
    expect(unlocked(root, 1_000 + 4 * hour - 1)).toBe(true);
    expect(unlocked(root, 1_000 + 4 * hour)).toBe(false);
    unlock(root, 1_000);
    lock(root);
    expect(unlocked(root, 1_000)).toBe(false);
    expect(() => lock(root)).not.toThrow();
  });

  it("reports changed locked files with the unlock instruction, and nothing while unlocked", () => {
    const { root } = makeRepo();
    const findings = lockFindings(root, ["tooling/harness/cli.ts", "src/modules/a/index.ts", ".github/workflows/check.yml"]);
    expect(findings.map((finding) => finding.file)).toEqual(["tooling/harness/cli.ts", ".github/workflows/check.yml"]);
    expect(findings[0]).toMatchObject({ rule: "harness-lock" });
    expect(findings[0]?.message).toContain("pnpm harness:unlock");
    unlock(root);
    expect(lockFindings(root, ["tooling/harness/cli.ts"])).toEqual([]);
  });

  it("does not report a locked file that a revert restored to its committed content", () => {
    const repo = makeRepo({ "tooling/harness/cli.ts": "export const a = 1;\n", "eslint.config.ts": "export default [];\n" });
    repo.write("tooling/harness/cli.ts", "export const a = 2;\n");
    expect(lockFindings(repo.root, ["tooling/harness/cli.ts"]).map((finding) => finding.file)).toEqual(["tooling/harness/cli.ts"]);
    repo.git("checkout", "--", "tooling/harness/cli.ts");
    expect(lockFindings(repo.root, ["tooling/harness/cli.ts"])).toEqual([]);
    repo.write("tooling/harness/new.ts", "export const b = 1;\n");
    repo.remove("eslint.config.ts");
    expect(lockFindings(repo.root, ["tooling/harness/new.ts", "eslint.config.ts"]).map((finding) => finding.file)).toEqual([
      "tooling/harness/new.ts",
      "eslint.config.ts",
    ]);
  });

  it("block 790f94: more than three locked files from one command ask for a restore, not an unlock", () => {
    const files = ["tooling/harness/cli.ts", "tooling/harness/config.ts", "tooling/harness/core/lock.ts", "harness.config.ts"];
    const repo = makeRepo({
      ...Object.fromEntries(files.map((file) => [file, "export const a = 1;\n"])),
      "harness.config.ts": `export default { workspaces: [{ path: ".", shape: "next-modules" }] };\n`,
    });
    for (const file of files)
      repo.write(file, file === "harness.config.ts" ? `export default { workspaces: [{ path: ".", shape: "next-modules" }] }\n` : "export const a = 1\n");
    const message =
      "4 harness files changed in one command: a formatter or codemod touched them, nobody meant to edit the harness. Restore them with `git checkout -- tooling/harness harness.config.ts` and keep that tool off the harness.";
    expect(shellLockFindings(repo.root, files)).toEqual([
      { rule: "harness-lock", file: "tooling/harness", message },
      { rule: "harness-lock", file: "harness.config.ts", message },
    ]);
    expect(shellLockFindings(repo.root, files.slice(0, 3))).toEqual(lockFindings(repo.root, files.slice(0, 3)));
  });
});

describe("a migrations folder in the config's locked list", () => {
  it("keeps a different remedy for each locked migration folder beside the ordinary lock advice", () => {
    const { root } = makeRepo();
    const config = { ...loadConfig(root), locked: ["supabase/migrations/", "apps/api/pb_migrations/"] };
    const files = ["tsconfig.json", "eslint.config.ts", "supabase/migrations/1.sql", "supabase/migrations/2.sql", "apps/api/pb_migrations/1.ts"];
    const report = formatFindings(lockFindings(root, files, config));
    for (const file of files) expect(report).toContain(`${file}:1 harness-lock`);
    expect(report.match(/pnpm harness:unlock/g)).toHaveLength(3);
    expect(report).toContain("remove supabase/migrations/ from");
    expect(report).toContain("remove apps/api/pb_migrations/ from");
  });

  it("says the entry denies new migrations and that applied ones are locked without it", () => {
    const config = { ...loadConfig(makeRepo({}).root), locked: ["supabase/migrations/", "vercel.json"] };
    const reason = lockReason("supabase/migrations/20260101000000_first.sql", config);
    expect(reason).toContain("`locked` in harness.config.ts lists supabase/migrations/, which denies new files there as well as edits");
    expect(reason).toContain("remove supabase/migrations/ from `locked`");
    expect(lockReason("vercel.json", config)).toContain("vercel.json is part of the harness and is locked");
    expect(lockReason("apps/api/pb_migrations/1_a.ts", { ...config, locked: ["apps/api/pb_migrations/"] })).toContain("lists apps/api/pb_migrations/");
  });
});

describe("the lock of a vite-spa workspace", () => {
  const APPS =
    'export default { workspaces: [{ path: "apps/web", shape: "vite-spa" }, { path: "apps/shop", shape: "vite-spa" }, { path: "apps/docs", shape: "next-modules" }] };\n';

  it("locks the Vite config and every tsconfig*.json, at the root and in a nested workspace, and leaves index.html open", () => {
    const top = makeRepo({ "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "vite-spa" }] };\n' });
    const locked = (repo: ReturnType<typeof makeRepo>, file: string): boolean => isLocked(file, loadConfig(repo.root), repo.root);
    for (const file of ["vite.config.ts", "tsconfig.app.json"]) expect(locked(top, file), file).toBe(true);
    expect(locked(top, "index.html")).toBe(false);
    const apps = makeRepo({ "harness.config.ts": APPS, "apps/web/package.json": "{}\n", "apps/docs/package.json": "{}\n" });
    for (const file of ["apps/web/vite.config.ts", "apps/web/tsconfig.app.json"]) expect(locked(apps, file), file).toBe(true);
    for (const file of ["apps/web/index.html", "apps/docs/vite.config.ts"]) expect(locked(apps, file), file).toBe(false);
  });

  it("opens a new workspace's configs until a commit holds a file of it", () => {
    const repo = makeRepo({ "harness.config.ts": APPS, "apps/web/package.json": "{}\n" });
    const configs = ["apps/shop/vite.config.ts", "apps/shop/tsconfig.app.json"];
    for (const file of configs) expect(isLocked(file, loadConfig(repo.root), repo.root), file).toBe(false);
    repo.write("apps/shop/package.json", "{}\n");
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "Add shop");
    for (const file of configs) expect(isLocked(file, loadConfig(repo.root), repo.root), file).toBe(true);
  });
});
