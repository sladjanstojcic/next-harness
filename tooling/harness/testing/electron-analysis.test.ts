import { describe, expect, it } from "vitest";
import { runTool } from "../core/gates/run-tool.ts";
import { depcruise } from "../tools/analysis.ts";
import { DESK_APP, electronProject } from "./repos/electron-repo.ts";

const ELECTRON = { path: "", shape: "electron-vite", tools: "eslint-prettier", next: false } as const;
const NOTES = "src/main/modules/notes";
const CRUISER = { ".dependency-cruiser.json": '{\n  "extends": "./tooling/harness/presets/dependency-cruiser-electron.json"\n}\n' };

const DATA_MODULE: Record<string, string> = {
  "src/main/modules/data/domain/size.ts": "export const size = (text: string): number => text.length;\n",
  "src/main/modules/data/domain/count.ts": 'import { size } from "./size";\n\nexport const count = size;\n',
  "src/main/modules/data/index.ts": 'export { count } from "./domain/count";\n',
  [`${NOTES}/domain/length.ts`]: 'import { count } from "../../data";\n\nexport const length = count;\n',
};

const BREAKING: Record<string, string> = {
  "src/main/app/register.ts": 'import { allNotes } from "../modules/notes/data/store";\n\nexport const register = allNotes;\n',
  "src/main/modules/tags/domain/tag.ts": "export const tag = (text: string): string => `#${text}`;\n",
  [`${NOTES}/data/tagged.ts`]: 'import { tag } from "../../tags/domain/tag";\n\nexport const tagged = tag;\n',
  "src/main/lib/log.ts": 'import { registerNotesHandlers } from "../modules/notes";\n\nexport const log = registerNotesHandlers;\n',
  "src/main/lib/size.ts": 'import { createWindow } from "../app/window";\n\nexport const size = createWindow;\n',
  [`${NOTES}/domain/total.ts`]:
    'import { readFileSync } from "node:fs";\nimport { app } from "electron";\nimport { allNotes } from "../data/store";\n\nexport const total = [readFileSync, app, allNotes];\n',
  [`${NOTES}/domain/total.test-d.ts`]: 'import type { Stats } from "node:fs";\n\nexport type Probe = Stats;\n',
  [`${NOTES}/index.ts`]: 'export { registerNotesHandlers } from "./handlers";\nexport { tags } from "../tags";\n',
  "src/main/modules/tags/index.ts": 'import { registerNotesHandlers } from "../notes";\n\nexport const tags = registerNotesHandlers;\n',
};

const cruise = async (files: Record<string, string>): Promise<string[]> => {
  const { root } = electronProject({ ...DESK_APP, ...CRUISER, ...files });
  return (
    await runTool(
      root,
      depcruise.report(root, ELECTRON, new Set(), () => undefined),
    )
  ).map(({ rule, file }) => `${rule} ${file}`);
};

describe("dependency-cruiser for the main process of an electron-vite workspace", () => {
  it("passes a main process whose app/ reaches a module through its index.ts, and a module named data", async () => {
    expect(await cruise(DATA_MODULE)).toEqual([]);
  }, 120_000);

  it("finds each main-process boundary: the module's entry, lib/ below the modules, a pure domain/ and cycles between modules", async () => {
    const found = await cruise(BREAKING);
    expect(found.filter((entry) => /^no-circular src\/main\/modules\/(?:notes|tags)\/index\.ts$/.test(entry)).length).toBeGreaterThan(0);
    const count = (entry: string): number => found.filter((one) => one === entry).length;
    expect(Object.fromEntries([...new Set(found)].filter((entry) => !entry.startsWith("no-circular")).map((entry) => [entry, count(entry)]))).toEqual({
      "main-module-public-api src/main/app/register.ts": 1,
      [`main-module-public-api ${NOTES}/data/tagged.ts`]: 1,
      "main-lib-not-modules src/main/lib/log.ts": 1,
      "main-lib-not-modules src/main/lib/size.ts": 1,
      [`main-domain-no-node ${NOTES}/domain/total.ts`]: 1,
      // electron and the module's own data/.
      [`main-domain-pure ${NOTES}/domain/total.ts`]: 2,
    });
  }, 120_000);
});

describe("dependency-cruiser for the renderer of an electron-vite workspace", () => {
  it("lets a domain type test reach another module's fixture in components/", async () => {
    const renderer = "src/renderer/src/modules";
    const files = {
      [`${renderer}/notes/components/note.fixture.ts`]: 'export const fakeNote = { title: "a" };\n',
      [`${renderer}/board/domain/view.test-d.ts`]:
        'import type { fakeNote } from "../../notes/components/note.fixture";\n\nexport type View = typeof fakeNote;\n',
    };
    expect(await cruise(files)).toEqual([]);
  }, 120_000);
});
