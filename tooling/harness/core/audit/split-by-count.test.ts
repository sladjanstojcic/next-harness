import { describe, expect, it } from "vitest";
import { FOLDER_SPLIT_ADVICE } from "../../shapes/limits.ts";
import { MAKERKIT_ROUTE, makerkitRepo } from "../../testing/repos/makerkit-repo.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { checkPath, resolveHarness } from "../path-check.ts";
import { audit, auditChanged } from "./audit.ts";
import { listFiles } from "./list-files.ts";
import { auditPaths } from "./path-rules.ts";

const repoOf = (files: string[], extra: Record<string, string> = {}) =>
  makeRepo({ ...extra, ...Object.fromEntries(files.map((file) => [file, "export {};\n"])) });

const found = (root: string, rule: string) =>
  auditPaths(root, listFiles(root))
    .filter((finding) => finding.rule === rule)
    .sort((a, b) => a.file.localeCompare(b.file));

const accepted = (root: string, path: string): boolean => checkPath(path, resolveHarness(root)).ok;

describe("folder-suffix-sibling", () => {
  it("leaves two Makerkit routes whose segments share a prefix, since a move would change a URL, and judges private folders", () => {
    const page = "export default function Page() {\n  return null;\n}\n";
    const repo = makerkitRepo({
      [`${MAKERKIT_ROUTE}/articles/page.tsx`]: page,
      [`${MAKERKIT_ROUTE}/articles-old/page.tsx`]: page,
      [`${MAKERKIT_ROUTE}/_components/card/frame.tsx`]: "export const frame = 1;\n",
      [`${MAKERKIT_ROUTE}/_components/card-old/frame.tsx`]: "export const frame = 1;\n",
    });
    expect(found(repo.root, "folder-suffix-sibling").map(({ file }) => file)).toEqual([`${MAKERKIT_ROUTE}/_components/card-old/frame.tsx`]);
  });

  it("leaves a Makerkit route whose only fixed entry is a static sitemap, since a move would change its URL", () => {
    const repo = makerkitRepo({
      [`${MAKERKIT_ROUTE}/articles/page.tsx`]: "export default function Page() {\n  return null;\n}\n",
      [`${MAKERKIT_ROUTE}/articles-old/sitemap.xml`]: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset></urlset>\n',
      [`${MAKERKIT_ROUTE}/articles-old/_components/title.tsx`]: "export const title = 1;\n",
    });
    expect(found(repo.root, "folder-suffix-sibling")).toEqual([]);
  });

  it("reports a folder that repeats a sibling's name with a suffix, with a destination the path check takes", () => {
    const repo = repoOf([
      "src/modules/printer/index.ts",
      "src/modules/printer/server/jobs.ts",
      "src/modules/printer-routes/server/queue.ts",
      "src/modules/printer-routes/server/routes.ts",
    ]);
    const findings = found(repo.root, "folder-suffix-sibling");
    expect(findings.map(({ file }) => file)).toEqual(["src/modules/printer-routes/server/queue.ts", "src/modules/printer-routes/server/routes.ts"]);
    const [first] = findings;
    expect(first?.message).toContain("src/modules/printer-routes/ repeats the name of src/modules/printer/ beside it with a suffix");
    expect(first?.message).toContain("move this file to src/modules/printer/server/routes/queue.ts, making routes/ an area inside src/modules/printer/");
    expect(accepted(repo.root, "src/modules/printer/server/routes/queue.ts")).toBe(true);
    expect(first?.message.endsWith(FOLDER_SPLIT_ADVICE)).toBe(true);
  });

  it("tells user-settings/ to make settings/ an area inside user/", () => {
    const repo = repoOf(["src/modules/user/components/profile.tsx", "src/modules/user-settings/components/form.tsx"]);
    const [finding] = found(repo.root, "folder-suffix-sibling");
    expect(finding?.message).toContain("move this file to src/modules/user/components/settings/form.tsx, making settings/ an area inside src/modules/user/");
    expect(accepted(repo.root, "src/modules/user/components/settings/form.tsx")).toBe(true);
  });

  it("sends a file of notes-2/ into notes/ when an area there would nest too deep", () => {
    const repo = repoOf(["src/modules/notes/domain/tags/a.ts", "src/modules/notes/domain/tags-2/c.ts"]);
    const [finding] = found(repo.root, "folder-suffix-sibling");
    expect(finding?.message).toContain("move this file to src/modules/notes/domain/tags/c.ts, or name the folder after its own topic");
    expect(accepted(repo.root, "src/modules/notes/domain/tags/c.ts")).toBe(true);
  });

  it("asks only for the folder's own topic when every destination is taken", () => {
    const repo = repoOf(["src/shared/components/user/card.tsx", "src/shared/components/user-settings/card.tsx"]);
    const [finding] = found(repo.root, "folder-suffix-sibling");
    expect(finding?.message).toContain("src/shared/components/user-settings/ repeats the name of src/shared/components/user/ beside it with a suffix");
    expect(finding?.message).toContain("name the folder after its own topic");
    expect(finding?.message).not.toContain("move this file");
  });

  it("never sends a file onto a kit file, and reports the project's own suffix folder beside a kit folder", () => {
    const owned = (paths: string[]) => ({
      "harness.config.ts": `export default { workspaces: [{ path: ".", shape: "next-modules" }], owned: ${JSON.stringify(paths)} };\n`,
    });
    const kit = "src/shared/components/card/tag.tsx";
    const beside = repoOf(
      [kit, "src/shared/components/card/frame.tsx", "src/shared/components/card-panel/tag.tsx"],
      owned(["src/shared/components/card/frame.tsx", "src/shared/components/card-panel/"]),
    );
    const [finding] = found(beside.root, "folder-suffix-sibling");
    expect(finding?.file).toBe("src/shared/components/card-panel/tag.tsx");
    expect(finding?.message).not.toContain(`move this file to ${kit}`);
    const alone = repoOf([kit, "src/shared/components/card-panel/tag.tsx"], owned(["src/shared/components/card-panel/"]));
    expect(found(alone.root, "folder-suffix-sibling").map(({ file }) => file)).toEqual(["src/shared/components/card-panel/tag.tsx"]);
  });

  it("leaves alone names that share a prefix without a hyphen, route folders and folders of tests only", () => {
    const repo = repoOf([
      "src/modules/notes/index.ts",
      "src/modules/notebook/index.ts",
      "src/app/blog/page.tsx",
      "src/app/blog-posts/page.tsx",
      "src/modules/notes/domain/title.ts",
      "src/modules/notes/domain/title.test.ts",
      "src/modules/notes-2/domain/title.test.ts",
      "src/modules/notes-2/domain/title.fixture.ts",
    ]);
    expect(found(repo.root, "folder-suffix-sibling")).toEqual([]);
  });
});

describe("one-file-folder", () => {
  it("reports an area subfolder with one source file, with a destination the path check takes, and not one with two", () => {
    const repo = repoOf([
      "src/modules/notes/domain/title.ts",
      "src/modules/notes/domain/tags/tag.ts",
      "src/modules/notes/server/files/read.ts",
      "src/modules/notes/server/files/write.ts",
    ]);
    const findings = found(repo.root, "one-file-folder");
    expect(findings.map(({ file }) => file)).toEqual(["src/modules/notes/domain/tags/tag.ts"]);
    expect(findings[0]?.message).toBe(
      "src/modules/notes/domain/tags/ holds one source file. A folder for one file is a split by count: keep the file beside its neighbours, as in src/modules/notes/domain/tag.ts, or move a whole topic into this folder.",
    );
    expect(accepted(repo.root, "src/modules/notes/domain/tag.ts")).toBe(true);
  });

  it("counts neither tests, type tests nor fixtures as the folder's source file", () => {
    const repo = repoOf([
      "src/modules/notes/domain/tags/tag.ts",
      "src/modules/notes/domain/tags/tag.test.ts",
      "src/modules/notes/domain/tags/tag.test-d.ts",
      "src/modules/notes/domain/tags/tag.fixture.ts",
    ]);
    expect(found(repo.root, "one-file-folder").map(({ file }) => file)).toEqual(["src/modules/notes/domain/tags/tag.ts"]);
  });

  it("gives none for a module with only its entry and one domain/ file", () => {
    const repo = repoOf(["src/modules/notes/index.ts", "src/modules/notes/domain/title.ts"]);
    expect(found(repo.root, "one-file-folder")).toEqual([]);
  });

  it("reports a module whose one source file is not an entry", () => {
    const repo = repoOf(["src/modules/notes/domain/title.ts"]);
    const findings = found(repo.root, "one-file-folder");
    expect(findings.map(({ file }) => file)).toEqual(["src/modules/notes/domain/title.ts"]);
    expect(findings[0]?.message).toContain("src/modules/notes/ holds one source file. A folder for one file is a split by count");
  });

  it("exempts a folder whose only file is a tool's fixed entry, such as a Supabase function's index.ts", () => {
    const repo = repoOf(["supabase/functions/send-email/index.ts", "src/shared/lib/format.ts"], {
      "harness.config.ts":
        'export default { workspaces: [{ path: ".", shape: "next-modules" }, { path: "supabase", shape: "supabase" }], root: { entries: ["supabase"] } };\n',
    });
    expect(found(repo.root, "one-file-folder")).toEqual([]);
  });

  it("reports an index.ts alone in an ordinary area folder: only a tool's own layout fixes that name", () => {
    const repo = repoOf(["src/shared/lib/money/index.ts", "src/shared/lib/format.ts"]);
    expect(found(repo.root, "one-file-folder").map(({ file }) => file)).toEqual(["src/shared/lib/money/index.ts"]);
  });

  it("judges a folder named modules/ outside a module layout as an area, like any other name", () => {
    const repo = repoOf(["scripts/modules/colors/mix.ts", "scripts/tools/shades/blend.ts", "src/shared/lib/format.ts"]);
    expect(found(repo.root, "one-file-folder").map(({ file }) => file)).toEqual(["scripts/modules/colors/mix.ts", "scripts/tools/shades/blend.ts"]);
  });

  it("exempts a Makerkit route folder whose only file is a Next metadata file", () => {
    const sitemap = `${MAKERKIT_ROUTE}/archive/sitemap.ts`;
    const repo = makerkitRepo({ [sitemap]: "export default function sitemap() {\n  return [];\n}\n" });
    expect(found(repo.root, "one-file-folder").filter(({ file }) => file === sitemap)).toEqual([]);
  });

  it("leaves a module's first file to Done, since its entry comes one call later", () => {
    const repo = repoOf(["src/modules/notes/domain/title.ts"]);
    expect(auditChanged(repo.root, ["src/modules/notes/domain/title.ts"])).toEqual([]);
    expect(audit(repo.root).map(({ rule }) => rule)).toContain("one-file-folder");
  });

  it("exempts a route folder whose only file is the page Next loads by its fixed name", () => {
    const page = `${MAKERKIT_ROUTE}/page.tsx`;
    const repo = makerkitRepo({ [page]: "export default function Page() {\n  return null;\n}\n" });
    expect(found(repo.root, "one-file-folder").filter(({ file }) => file === page)).toEqual([]);
  });

  it("reports a Next special name alone in a private folder of a Makerkit route, which no URL reads", () => {
    const page = `${MAKERKIT_ROUTE}/_components/price/page.tsx`;
    const repo = makerkitRepo({ [page]: "export function Price() {\n  return null;\n}\n" });
    expect(found(repo.root, "one-file-folder").map(({ file }) => file)).toContain(page);
  });

  it("leaves the root layout's folders outside code, such as docs/, and still judges tooling/", () => {
    const repo = repoOf([
      "docs/research/2026-01-05/charts/probe/plot.ts",
      "docs/notes/a.ts",
      "docs/notes-old/b.ts",
      "tooling/colors/mix/blend.ts",
      "src/shared/lib/format.ts",
    ]);
    expect(found(repo.root, "one-file-folder").map(({ file }) => file)).toEqual(["tooling/colors/mix/blend.ts"]);
    expect(found(repo.root, "folder-suffix-sibling")).toEqual([]);
  });

  it("leaves a folder the project registers in root.entries, and still judges the shape's own code the config also lists", () => {
    const repo = repoOf(["handbook/research/chart.ts", "handbook/research-old/plot.ts", "src/shared/lib/dates/format.ts", "src/shared/lib/money.ts"], {
      "harness.config.ts": 'export default { workspaces: [{ path: ".", shape: "next-modules" }], root: { entries: ["handbook", "src"] } };\n',
    });
    expect(found(repo.root, "one-file-folder").map(({ file }) => file)).toEqual(["src/shared/lib/dates/format.ts"]);
    expect(found(repo.root, "folder-suffix-sibling")).toEqual([]);
  });

  it("counts no Playwright spec of an e2e workspace as a folder's source file, while folder-size still does", () => {
    const specs = Array.from({ length: 11 }, (_, index) => `apps/e2e/tests/editor/board/card-${index}.spec.ts`);
    const repo = repoOf(
      ["apps/e2e/tests/editor/account/login.spec.ts", "apps/e2e/tests/editor/menu/menu.po.ts", "apps/e2e/tests/editor/menu/open.spec.ts", ...specs],
      {
        "harness.config.ts":
          'export default { workspaces: [{ path: ".", shape: "next-modules" }, { path: "apps/e2e", shape: "e2e" }], root: { entries: ["apps"] } };\n',
      },
    );
    expect(found(repo.root, "one-file-folder").map(({ file }) => file)).toEqual(["apps/e2e/tests/editor/menu/menu.po.ts"]);
    expect(found(repo.root, "folder-size")).toHaveLength(11);
  });

  it("leaves alone a workspace's own folder that holds only its config", () => {
    const repo = repoOf(["packages/invoices/eslint.config.ts", "src/shared/lib/format.ts"], {
      "harness.config.ts":
        'export default { workspaces: [{ path: ".", shape: "next-modules" }, { path: "packages/*", shape: "package" }], root: { entries: ["packages"] } };\n',
    });
    expect(found(repo.root, "one-file-folder")).toEqual([]);
  });
});
