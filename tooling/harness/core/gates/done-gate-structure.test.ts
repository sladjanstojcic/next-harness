import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { doneGate } from "./done-gate.ts";
import * as runner from "./run-tool.ts";

afterEach(() => vi.restoreAllMocks());

const source = (name: string): string => `export const ${name} = 1;\n`;

describe("Done judges a split by count that this turn's edit made", () => {
  it("blocks the file left alone in its folder when the turn deleted its neighbour", async () => {
    const repo = makeRepo({ "src/shared/lib/dates/parse.ts": source("parse"), "src/shared/lib/dates/format.ts": source("format") }, { agents: true });
    repo.remove("src/shared/lib/dates/parse.ts");
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await doneGate(repo.root, ["src/shared/lib/dates/parse.ts"]);
    expect(result.passed).toBe(false);
    expect(result.findings).toContainEqual(expect.objectContaining({ rule: "one-file-folder", file: "src/shared/lib/dates/format.ts" }));
  });

  it("leaves the one-file finding outside this turn's files when the turn edited only the folder's test", async () => {
    const repo = makeRepo(
      { "src/shared/lib/dates/format.ts": source("format"), "src/shared/lib/dates/format.test.ts": 'import { it } from "vitest";\nit("formats", () => {});\n' },
      { agents: true },
    );
    repo.write("src/shared/lib/dates/format.test.ts", 'import { it } from "vitest";\nit("formats a date", () => {});\n');
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await doneGate(repo.root, ["src/shared/lib/dates/format.test.ts"]);
    expect(result.findings).toEqual([]);
    expect(result.preExisting).toContainEqual(expect.objectContaining({ rule: "one-file-folder", file: "src/shared/lib/dates/format.ts" }));
  });

  it("blocks the longer sibling's files when the turn added the shorter sibling", async () => {
    const repo = makeRepo(
      {
        "src/shared/components/card-panel/header.tsx": source("header"),
        "src/shared/components/card-panel/footer.tsx": source("footer"),
      },
      { agents: true },
    );
    const added = ["src/shared/components/card/body.tsx", "src/shared/components/card/frame.tsx"];
    for (const file of added) repo.write(file, source("body"));
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await doneGate(repo.root, added);
    expect(result.passed).toBe(false);
    expect(result.findings).toContainEqual(expect.objectContaining({ rule: "folder-suffix-sibling", file: "src/shared/components/card-panel/header.tsx" }));
  });

  it("leaves a page object's one-file finding outside this turn's files when the turn added a Playwright spec beside it", async () => {
    const repo = makeRepo(
      {
        "harness.config.ts":
          'export default { workspaces: [{ path: ".", shape: "next-modules" }, { path: "apps/e2e", shape: "e2e" }], root: { entries: ["apps"] } };\n',
        "apps/e2e/tests/editor/menu/menu.po.ts": source("menu"),
        "apps/e2e/tests/editor/board.po.ts": source("board"),
      },
      { agents: true },
    );
    repo.write("apps/e2e/tests/editor/menu/open.spec.ts", source("open"));
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await doneGate(repo.root, ["apps/e2e/tests/editor/menu/open.spec.ts"]);
    const onPageObject = { rule: "one-file-folder", file: "apps/e2e/tests/editor/menu/menu.po.ts" };
    expect(result.findings).not.toContainEqual(expect.objectContaining(onPageObject));
    expect(result.preExisting).toContainEqual(expect.objectContaining(onPageObject));
  });

  it("leaves a one-file folder elsewhere outside this turn's files", async () => {
    const repo = makeRepo({ "src/shared/lib/dates/format.ts": source("format"), "src/shared/lib/money.ts": source("money") }, { agents: true });
    repo.write("src/shared/lib/cost.ts", source("cost"));
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await doneGate(repo.root, ["src/shared/lib/cost.ts"]);
    expect(result.findings).toEqual([]);
    expect(result.preExisting).toContainEqual(expect.objectContaining({ rule: "one-file-folder", file: "src/shared/lib/dates/format.ts" }));
  });
});
