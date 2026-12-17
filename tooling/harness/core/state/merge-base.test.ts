import { describe, expect, it } from "vitest";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { changedSinceMergeBase } from "./merge-base.ts";

const limit = [
  'import { formatNumber } from "../../shared/lib/format.ts";',
  'import type { Note } from "./types.ts";',
  "",
  "export function overLimit(notes: Note[], limit: number): boolean {",
  "  const count = notes.filter((note) => note.archived === false).length;",
  "  return count > limit;",
  "}",
  "",
  "export function limitLabel(limit: number): string {",
  "  return `At most ${formatNumber(limit)} notes`;",
  "}",
  "",
].join("\n");

const listed = [
  "import {",
  "  formatDate,",
  "  formatNumber,",
  '} from "../../shared/lib/format.ts";',
  'import "./register.ts";',
  'export { overLimit } from "./limit.ts";',
  "",
  "export function noteLine(title: string, count: number, at: Date): string {",
  "  return `${title}: ${formatNumber(count)} on ${formatDate(at)}`;",
  "}",
  "",
].join("\n");

/** A repository whose remote default branch is the first commit, so what the test commits next differs from the merge base. */
function branched(files: Record<string, string>): RepoFixture {
  const repo = makeRepo(files);
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  return repo;
}

/** What `git mv` does: the content leaves one path for another, which git then detects as a rename. */
function move(repo: RepoFixture, from: string, to: string): void {
  repo.write(to, repo.read(from));
  repo.remove(from);
}

function commit(repo: RepoFixture): void {
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "Change");
}

describe("files changed since the merge base", () => {
  it("is null without a merge base", () => {
    expect(changedSinceMergeBase(makeRepo({ "src/a.ts": limit }).root, "")).toBeNull();
  });

  it("leaves out a file moved with git mv and not edited", () => {
    const repo = branched({ "src/domain/limit.ts": limit });
    move(repo, "src/domain/limit.ts", "src/modules/notes/domain/limit.ts");
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual([]);
  });

  it("leaves out a moved file whose only changed lines are import and re-export specifiers", () => {
    const repo = branched({ "src/domain/limit.ts": limit, "src/domain/line.ts": listed });
    move(repo, "src/domain/limit.ts", "src/modules/notes/domain/limit.ts");
    move(repo, "src/domain/line.ts", "src/modules/notes/domain/line.ts");
    repo.write("src/modules/notes/domain/limit.ts", limit.replace('"../../shared/lib/format.ts"', '"../../../../shared/lib/format.ts"'));
    repo.write(
      "src/modules/notes/domain/line.ts",
      listed
        .replace('} from "../../shared/lib/format.ts";', "} from '../../../../shared/lib/format.ts';")
        .replace('import "./register.ts";', 'import "../register.ts"')
        .replace('export { overLimit } from "./limit.ts";', 'export { overLimit } from "./rules/limit.ts";'),
    );
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual([]);
  });

  it("lists a moved file with a changed line of logic under its new path", () => {
    const repo = branched({ "src/domain/limit.ts": limit });
    move(repo, "src/domain/limit.ts", "src/modules/notes/domain/limit.ts");
    repo.write(
      "src/modules/notes/domain/limit.ts",
      limit.replace('"../../shared/lib/format.ts"', '"../../../../shared/lib/format.ts"').replace("count > limit", "count >= limit"),
    );
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual(["src/modules/notes/domain/limit.ts"]);
  });

  it.each([
    ["a re-export of another binding", 'export { overLimit } from "./limit.ts";', 'export { noteLine as overLimit } from "./rules/limit.ts";'],
    ["an added side-effect import", 'import "./register.ts";', 'import "../register.ts";\nimport "../extra.ts";'],
    ["an added empty import list", 'import "./register.ts";', 'import "../register.ts";\nimport {} from "../extra.ts";'],
  ])("lists a moved file with %s", (_case, before, after) => {
    const repo = branched({ "src/domain/line.ts": listed });
    move(repo, "src/domain/line.ts", "src/modules/notes/domain/line.ts");
    repo.write("src/modules/notes/domain/line.ts", listed.replace(before, after));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual(["src/modules/notes/domain/line.ts"]);
  });

  it.each([
    ["adds", "", 'import {} from "./register.ts";\n', ["limit.ts"]],
    ["removes", 'import {} from "./register.ts";\n', "", ["limit.ts"]],
    ["rewrites the path of", 'import {} from "./register.ts";\n', 'import {} from "../register.ts";\n', []],
    ["adds a type-only import with", "", 'import type {} from "./types.ts";\n', []],
    ["adds a default import with", "", 'import register, {} from "./register.ts";\n', []],
  ])("selects the expected files when an in-place edit %s an empty import list", (_case, before, after, expected) => {
    const repo = branched({ "limit.ts": before + limit });
    repo.write("limit.ts", after + limit);
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual(expected);
  });

  it.each([
    ["two statements swapped", (text: string) => text.replace("result *= 3;\nresult += 4;", "result += 4;\nresult *= 3;")],
    ["a changed string that holds the word from", (text: string) => text.replace('"draft"', '"published"')],
  ])("lists a moved file with %s", (_case, edit) => {
    const text = [
      'import { a } from "./a.ts";',
      "let result = 2;",
      "result *= 3;",
      "result += 4;",
      "export const label = 'Copy from \"draft\"';",
      limit.split("\n").slice(2).join("\n"),
    ].join("\n");
    const repo = branched({ "src/domain/c.ts": text });
    move(repo, "src/domain/c.ts", "src/modules/notes/domain/c.ts");
    repo.write("src/modules/notes/domain/c.ts", edit(text).replace('"./a.ts"', '"../a.ts"'));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual(["src/modules/notes/domain/c.ts"]);
  });

  it("lists a moved file whose object property named import changed", () => {
    const text = ['import { a } from "./a.ts";', "export const labels = {", '  import: "Upload",', "};", limit.split("\n").slice(2).join("\n")].join("\n");
    const repo = branched({ "src/domain/e.ts": text });
    move(repo, "src/domain/e.ts", "src/modules/notes/domain/e.ts");
    repo.write("src/modules/notes/domain/e.ts", text.replace('"Upload"', '"Restore"').replace('"./a.ts"', '"../a.ts"'));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual(["src/modules/notes/domain/e.ts"]);
  });

  it("leaves out a moved file whose imports were merged into one import from a module's entry", () => {
    const text = ['import { send } from "../sending/send.ts";', 'import { retry } from "../sending/retry.ts";', limit.split("\n").slice(2).join("\n")].join(
      "\n",
    );
    const repo = branched({ "src/main/queue/f.ts": text });
    move(repo, "src/main/queue/f.ts", "src/main/modules/queue/domain/f.ts");
    repo.write("src/main/modules/queue/domain/f.ts", text.replace(/^import[^\n]*\nimport[^\n]*/, 'import { retry, send } from "../../sending/index.ts";'));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual([]);
  });

  it("leaves out an import whose module path sits on the line after from", () => {
    const text = ["import { a } from", '  "./a.ts";', limit.split("\n").slice(2).join("\n")].join("\n");
    const repo = branched({ "src/domain/d.ts": text });
    move(repo, "src/domain/d.ts", "src/modules/notes/domain/d.ts");
    repo.write("src/modules/notes/domain/d.ts", text.replace('"./a.ts"', '"../a.ts"'));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual([]);
  });

  it("leaves out a path-only rewrite that keeps a comment or an import attribute after the path", () => {
    const text = 'import data from "./data.json" with { type: "json" };\nimport { a } from "./a.ts"; // Public entry\n' + limit.split("\n").slice(2).join("\n");
    const repo = branched({ "src/domain/b.ts": text });
    move(repo, "src/domain/b.ts", "src/modules/notes/domain/b.ts");
    repo.write("src/modules/notes/domain/b.ts", text.replace('"./data.json"', '"../data.json"').replace('"./a.ts"', '"../a.ts"'));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual([]);
  });

  it.each([
    ["leaves out", (text: string) => text, []],
    ["lists", (text: string) => text.replace("count > limit", "count >= limit"), ["new/limit.ts"]],
  ])("%s a file moved into the workspace from another one", (_case, edit, expected) => {
    const repo = branched({ "apps/other/old/limit.ts": limit });
    move(repo, "apps/other/old/limit.ts", "apps/web/new/limit.ts");
    repo.write("apps/web/new/limit.ts", edit(repo.read("apps/web/new/limit.ts")));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "apps/web")).toEqual(expected);
  });

  it("leaves out a file that stayed in place and had only its imports rewritten by the move", () => {
    const text = ['import { send } from "../sending/send.ts";', 'import { retry } from "../sending/retry.ts";', limit.split("\n").slice(2).join("\n")].join(
      "\n",
    );
    const repo = branched({ "src/main/app/handlers.ts": text });
    repo.write("src/main/app/handlers.ts", text.replace(/^import[^\n]*\nimport[^\n]*/, 'import { retry, send } from "../modules/sending/index.ts";'));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual([]);
  });

  it("lists added and edited files and leaves out deleted ones", () => {
    const repo = branched({ "src/domain/limit.ts": limit, "src/domain/line.ts": listed, "src/old.ts": "export const old = 1;\n" });
    repo.write("src/domain/limit.ts", limit.replace("count > limit", "count >= limit"));
    repo.write("src/domain/added.ts", "export const added = 1;\n");
    repo.remove("src/old.ts");
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "")).toEqual(["src/domain/added.ts", "src/domain/limit.ts"]);
  });

  it("gives a workspace's files relative to it and leaves out other workspaces", () => {
    const repo = branched({ "apps/web/src/limit.ts": limit, "apps/admin/src/limit.ts": limit });
    repo.write("apps/web/src/limit.ts", limit.replace("count > limit", "count >= limit"));
    repo.write("apps/admin/src/limit.ts", limit.replace("count > limit", "count >= limit"));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "apps/web")).toEqual(["src/limit.ts"]);
  });
});

describe("selection for mutation tests", () => {
  it("skips comments and spacing only for mutation testing", () => {
    const file = "src/domain/price.ts";
    const repo = branched({ [file]: limit });
    repo.write(file, "/** Price check */\n" + limit.replace("count > limit", "count>limit /* inclusive? */"));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "", "mutation")).toEqual([]);
    expect(changedSinceMergeBase(repo.root, "")).toEqual([file]);
  });

  it.each([
    ["boundary", "return a < b;", "return a <= b;"],
    ["automatic semicolon", "return a;", "return\na;"],
    ["template", "return `a b`;", "return `a  b`;"],
    ["regexp", "return / +/;", "return /  +/;"],
    ["directive", "return a;", "/* Stryker disable next-line all */\nreturn a;"],
    ["compiler pragma", "return a;", "// @ts-ignore\nreturn a;"],
    ["returned value", "return a;", "return b;"],
  ])("keeps a change to a %s", (_name, before, after) => {
    const file = "src/domain/price.ts";
    const source = (body: string) => `export function price(a: number, b: number) {\n${body}\n}\n`;
    const repo = branched({ [file]: source(before) });
    repo.write(file, source(after));
    commit(repo);
    expect(changedSinceMergeBase(repo.root, "", "mutation")).toEqual([file]);
  });
});
