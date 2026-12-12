import path from "node:path";
import { describe, expect, it } from "vitest";
import { audit } from "../../core/audit/audit.ts";
import { parseEvent } from "../../core/hooks/event.ts";
import { checkGuards } from "../../core/hooks/guards.ts";
import { checkPath, resolveHarness } from "../../core/path-check.ts";
import { PB, PB_MIGRATION, pocketbaseRepo } from "../../testing/repos/pocketbase-repo.ts";

describe("pocketbase shape", () => {
  const harness = resolveHarness(pocketbaseRepo().root);
  const verdict = (file: string) => checkPath(`${PB}/${file}`, harness);

  it.each([
    "tsconfig.json",
    "tsconfig.build.json",
    "package.json",
    "README.md",
    "README-deploy.md",
    "AGENTS.md",
    "CLAUDE.md",
    ".gitignore",
    "pb_hooks/sessions.pb.ts",
    "pb_hooks/listing-sync.pb.ts",
    "pb_hooks/.gitkeep",
    "pb_hooks/modules/sessions/index.ts",
    "pb_hooks/modules/sessions/handlers.ts",
    "pb_hooks/modules/sessions/types.ts",
    "pb_hooks/modules/sessions/schemas.ts",
    "pb_hooks/modules/sessions/domain/title.ts",
    "pb_hooks/modules/sessions/domain/title.test.ts",
    "pb_hooks/modules/sessions/domain/title.fixture.ts",
    "pb_hooks/modules/sessions/domain/pricing/total.ts",
    "pb_hooks/modules/sessions/data/notes.ts",
    "pb_hooks/modules/sessions/data/notes/find.ts",
    "pb_hooks/modules/sessions/.gitkeep",
    "pb_hooks/modules/.gitkeep",
    "pb_hooks/modules/sessions/domain/.gitkeep",
    "pb_hooks/modules/sessions/data/notes/.gitkeep",
    "pb_hooks/lib/.gitkeep",
    "pb_hooks/lib/dates/.gitkeep",
    "pb_hooks/lib/stamp.ts",
    "pb_hooks/lib/dates/stamp.ts",
    "pb_migrations/001_first_collection.ts",
    "pb_migrations/1700000000_add-index.ts",
    "pb_migrations/.gitkeep",
    "shared/listing-values.ts",
    "shared/listings/listing-values.ts",
    "types/hosts/host.d.ts",
    "types/generated/host.d.ts",
    "shared/listings/.gitkeep",
    "types/pocketbase-0.40.5.d.ts",
    "types/pocketbase.d.ts",
    "types/contracts.ts",
    "types/host.d.ts",
    "types/LICENSE-PocketBase.md",
    "tests/renewals/admission.test.ts",
    "tests/renewals/olx-fixture.ts",
    "tests/access/matrix/calls/read.test.ts",
  ])("accepts %s", (file) => {
    expect(verdict(file)).toEqual({ ok: true });
  });

  it("accepts the fixture's own migration", () => {
    expect(checkPath(PB_MIGRATION, harness)).toEqual({ ok: true });
  });

  it.each([
    ["pb_public/index.html", "unknown-root"],
    ["release.json", "unknown-root"],
    ["pb_hooks/commands.ts", "module-shape"],
    ["pb_hooks/modules/renewals/renewals.pb.ts", "module-shape"],
    ["pb_hooks/Sessions.pb.ts", "file-name"],
    ["pb_hooks/modules/sessions/readme.md", "module-shape"],
    ["pb_hooks/modules/sessions/routes.ts", "module-shape"],
    ["pb_hooks/modules/sessions/server.ts", "module-shape"],
    ["pb_hooks/modules/sessions/domain/a/b/title.ts", "nesting"],
    ["pb_hooks/modules/sessions/domain/utils/title.ts", "generic-folder"],
    ["pb_hooks/modules/Sessions/index.ts", "file-name"],
    ["pb_hooks/modules/index.ts", "module-shape"],
    ["pb_hooks/lib/dates/a/stamp.ts", "nesting"],
    ["pb_hooks/lib/utils/stamp.ts", "generic-folder"],
    ["pb_hooks/lib/Dates/stamp.ts", "file-name"],
    ["pb_hooks/lib/readme.md", "module-shape"],
    ["pb_hooks/modules/sessions/domain/title.test-d.ts", "file-name"],
    ["pb_hooks/lib/dates/stamp.test-d.ts", "file-name"],
    ["pb_hooks/modules/Sessions/.gitkeep", "file-name"],
    ["pb_hooks/modules/sessions/routes/.gitkeep", "module-shape"],
    ["pb_hooks/modules/sessions/domain/utils/.gitkeep", "generic-folder"],
    ["pb_hooks/modules/sessions/domain/utils/extra/.gitkeep", "nesting"],
    ["pb_hooks/lib/utils/.gitkeep", "generic-folder"],
    ["pb_hooks/lib/dates/a/.gitkeep", "nesting"],
    ["pb_hooks/renewals/commands.ts", "module-shape"],
    ["pb_hooks/renewals/deep/commands.ts", "module-shape"],
    ["pb_migrations/add_index.ts", "module-shape"],
    ["pb_migrations/2026/001_first.ts", "module-shape"],
    ["pb_migrations/001_First.ts", "module-shape"],
    ["shared/values/listings/listing.ts", "nesting"],
    ["shared/utils/listing.ts", "generic-folder"],
    ["shared/Values/listing.ts", "file-name"],
    ["types/hosts/a/host.d.ts", "nesting"],
    ["types/common/host.d.ts", "generic-folder"],
    ["types/vendor/pocketbase-0.40.5.d.ts", "file-name"],
    ["types/invoices/pocketbase.d.ts", "file-name"],
    ["shared/ListingValues.ts", "file-name"],
    ["tests/admission.test.ts", "module-shape"],
    ["tests/a/b/c/d/read.test.ts", "nesting"],
    ["tests/helpers/olx.ts", "generic-folder"],
    ["pb_hooks/.hidden.ts", "hidden-file"],
    ["pb_migrations/001_first.js", "js-file"],
  ])("denies %s as %s", (file, rule) => {
    const found = verdict(file);
    expect(found).toMatchObject({ ok: false, rule });
    if (!found.ok && rule !== "js-file" && rule !== "unknown-root") expect(found.reason).toMatch(/\(PocketBase layout\)\.$/);
  });

  it("keeps pb_migrations/ flat with PocketBase's reason", () => {
    const found = verdict("pb_migrations/2026/001_first.ts");
    expect(found.ok ? "" : found.reason).toContain("PocketBase reads only the files directly in pb_migrations/");
  });

  it.each([
    ["pb_hooks/sessions/end-session.ts", "pb_hooks/modules/sessions/", "pb_hooks/modules/sessions/handlers.ts"],
    ["pb_hooks/renewals/deep/commands.ts", "pb_hooks/modules/renewals/", "pb_hooks/modules/renewals/data/deep/commands.ts"],
    ["pb_hooks/Old_Area/a.ts", "pb_hooks/modules/<module>/", "pb_hooks/modules/old-area/handlers.ts"],
    ["pb_hooks/commands.ts", "pb_hooks/modules/<module>/", "pb_hooks/modules/renewals/handlers.ts"],
  ])("sends %s to %s, a place the layout takes", (file, place, accepted) => {
    const found = verdict(file);
    expect(found.ok ? "" : found.reason).toContain(place);
    expect(found.ok ? "" : found.reason).toContain("pb_hooks/lib/");
    expect(verdict(accepted)).toEqual({ ok: true });
  });

  it("sends a type test to the unit test beside the code, which the build leaves out", () => {
    const found = verdict("pb_hooks/modules/sessions/domain/title.test-d.ts");
    expect(found.ok ? "" : found.reason).toContain("pb_hooks/modules/<module>/domain/<name>.test.ts");
    expect(verdict("pb_hooks/modules/sessions/domain/title.test.ts")).toEqual({ ok: true });
  });

  it("counts no folder size in pb_migrations", () => {
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`pocketbase/pb_migrations/${String(n + 2).padStart(3, "0")}_step.ts`, "\n"]));
    expect(audit(pocketbaseRepo(files).root).filter(({ rule }) => rule === "folder-size")).toEqual([]);
  });

  it("reports an eleventh entry file as folder-size, with the shape's guidance", () => {
    const files = Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`pocketbase/pb_hooks/area-${String(n)}.pb.ts`, "\n"]));
    const found = audit(pocketbaseRepo(files).root).filter(({ rule }) => rule === "folder-size");
    expect(found).toHaveLength(11);
    expect(found[0]?.message).toContain("(PocketBase layout)");
  });

  it("sends a full module to a second module and hook code every module uses to pb_hooks/lib/, since shared/ takes no PocketBase global", () => {
    const files = Object.fromEntries(Array.from({ length: 11 }, (_, n) => [`pocketbase/pb_hooks/modules/sessions/data/step-${String(n)}.ts`, "\n"]));
    const message = audit(pocketbaseRepo(files).root).find(({ rule }) => rule === "folder-size")?.message ?? "";
    expect(message).toContain("split a module that has grown past the limit into a second one in pb_hooks/modules/");
    expect(message).toContain("hook code every module uses belongs in pb_hooks/lib/, as in pb_hooks/lib/lookups/");
    expect(message).toContain("shared/ takes only plain values and types, with no PocketBase global");
    expect(verdict("pb_hooks/lib/lookups/find-user.ts")).toEqual({ ok: true });
  });

  it("asks for a test beside each domain/ file and not beside its test, fixture or data/ code", () => {
    const { root } = pocketbaseRepo({
      "pocketbase/pb_hooks/modules/sessions/domain/title.ts": "export const title = (name: string): string => name;\n",
      "pocketbase/pb_hooks/modules/sessions/domain/title.fixture.ts": "export const name = 'Acme';\n",
      "pocketbase/pb_hooks/modules/sessions/domain/total.ts": "export const total = 1;\n",
      "pocketbase/pb_hooks/modules/sessions/domain/total.test.ts": "export {};\n",
      "pocketbase/pb_hooks/modules/sessions/data/notes.ts": "export const notes = 1;\n",
    });
    const found = audit(root).filter(({ rule }) => rule === "domain-test");
    expect(found.map(({ file, message }) => [file, message])).toEqual([
      [
        "pocketbase/pb_hooks/modules/sessions/domain/title.ts",
        "Put the domain rule's test beside it at pocketbase/pb_hooks/modules/sessions/domain/title.test.ts (PocketBase layout).",
      ],
    ]);
    expect(checkPath("pocketbase/pb_hooks/modules/sessions/domain/title.test.ts", harness)).toEqual({ ok: true });
  });

  it("reports module syntax in an entry through the audit, on the entry's line", () => {
    const { root } = pocketbaseRepo({ "pocketbase/pb_hooks/sessions.pb.ts": "export const a = 1;\n" });
    const found = audit(root).filter(({ rule }) => rule === "pb-entry-module");
    expect(found.map(({ file, line }) => ({ file, line }))).toEqual([{ file: "pocketbase/pb_hooks/sessions.pb.ts", line: 1 }]);
  });

  it("reports shared/ code that hands a module's private handler to the app, through the audit", () => {
    const { root } = pocketbaseRepo({ "pocketbase/shared/read.ts": 'export { endSession } from "../pb_hooks/modules/sessions/handlers.js";\n' });
    const found = audit(root).filter(({ rule }) => rule === "module-public-api");
    expect(found.map(({ file, line }) => ({ file, line }))).toEqual([{ file: "pocketbase/shared/read.ts", line: 1 }]);
  });

  it("denies a write to the vendored declarations with the shape's own reason", () => {
    const { root } = pocketbaseRepo();
    const file = "pocketbase/types/pocketbase-0.40.5.d.ts";
    const event = parseEvent(
      "claude",
      { session_id: "s", cwd: root, hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: path.join(root, file), content: "" } },
      root,
    );
    expect(checkGuards(event, root)).toEqual({
      guard: "vendored-write",
      reason: `copy pb_data/types.d.ts, which PocketBase writes at its first serve, to ${file}; keep your own declarations in another file in types/`,
    });
  });
});
