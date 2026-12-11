import { describe, expect, it } from "vitest";
import { checkPath, resolveHarness } from "../core/path-check.ts";
import { makerkitRepo } from "../testing/repos/makerkit-repo.ts";
import { makeRepo } from "../testing/temp-repo.ts";

const SUPABASE = "apps/web/supabase";

describe("supabase shape", () => {
  const harness = resolveHarness(makerkitRepo().root);
  const verdict = (file: string) => checkPath(`${SUPABASE}/${file}`, harness);

  it.each([
    "config.toml",
    "seed.sql",
    "README.md",
    "README-access.md",
    "AGENTS.md",
    "CLAUDE.md",
    ".gitignore",
    "migrations/20221215192558_schema.sql",
    "migrations/20260529130000_restrict_mfa_billing_customers_nonces.sql",
    "migrations/.gitkeep",
    "schemas/00-privileges.sql",
    "schemas/21-profiles-and-modules.sql",
    "seeds/00-app-sequences.sql",
    "tests/database/00000-makerkit-helpers.sql",
    "tests/database/access-attacks.test.sql",
    "volume/access-volume.sql",
    "templates/confirm-email.html",
    "templates/static/logo.png",
    "functions/send-email/index.ts",
    "functions/_shared/cors.ts",
    "snippets/report.sql",
    ".branches/_current_branch",
    ".temp/cli-latest",
  ])("accepts %s", (file) => {
    expect(verdict(file)).toEqual({ ok: true });
  });

  it.each([
    ["migrations/schema.sql", "module-shape"],
    ["migrations/2022121519_schema.sql", "module-shape"],
    ["migrations/20221215192558_Schema.sql", "module-shape"],
    ["migrations/20221215192558_schema.ts", "module-shape"],
    ["migrations/old/20221215192558_schema.sql", "nesting"],
    ["schemas/privileges.sql", "module-shape"],
    ["schemas/1-privileges.sql", "module-shape"],
    ["schemas/00_privileges.sql", "module-shape"],
    ["tests/access.test.sql", "nesting"],
    ["tests/database/Access.test.sql", "file-name"],
    ["tests/database/nested/access.test.sql", "file-name"],
    ["seeds/sub/x.sql", "nesting"],
    ["schemas/auth/00-privileges.sql", "nesting"],
    ["volume/Volume.sql", "file-name"],
    ["migrations/.env", "hidden-file"],
    ["README.txt", "unknown-root"],
    ["notes.md", "unknown-root"],
    ["helpers/x.sql", "unknown-root"],
    ["functions/send-email/index.js", "js-file"],
  ])("denies %s with %s", (file, rule) => {
    expect(verdict(file)).toMatchObject({ ok: false, rule });
  });

  it("names the supabase command in the migration denial", () => {
    expect(verdict("migrations/schema.sql")).toEqual({
      ok: false,
      rule: "module-shape",
      reason: "Name migrations <14-digit timestamp>_<name>.sql; create them with supabase migration new <name>.",
    });
  });

  it.each([
    ["migrations/old/20221215192558_schema.sql", "the Supabase CLI reads only the files directly in migrations/"],
    ["schemas/auth/00-privileges.sql", "the Supabase CLI's default schema path reads only the files directly in schemas/"],
    ["seeds/demo/x.sql", "the seed path Supabase documents, ./seeds/*.sql, reads only the files directly in seeds/"],
    ["seeds/demo/x.sql", "nested paths listed in config.toml are outside what the harness checks"],
  ])("keeps %s flat with the tool's reason", (file, reason) => {
    const found = verdict(file);
    expect(found.ok ? "" : found.reason).toContain(reason);
  });

  it("judges a root supabase workspace the same way", () => {
    const { root } = makeRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: "supabase", shape: "supabase" }], root: { entries: ["supabase"] } };\n',
    });
    const dashboard = resolveHarness(root);
    expect(checkPath("supabase/migrations/20240101000000_init.sql", dashboard)).toEqual({ ok: true });
    expect(checkPath("supabase/migrations/init.sql", dashboard)).toMatchObject({ ok: false, rule: "module-shape" });
  });
});
