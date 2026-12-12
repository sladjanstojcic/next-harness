import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, it } from "vitest";

import { templateRepo } from "./template-repo.ts";

function cruise(files: Record<string, string>, folders: string[]): { status: number | null; output: string } {
  const { root } = templateRepo(files);
  const args = [...folders, "--config", ".dependency-cruiser.json", "--output-type", "err-long"];
  const result = spawnSync(join(root, "node_modules/.bin/depcruise"), args, { cwd: root, encoding: "utf8", timeout: 90_000 });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

const ACTION = '"use server";\nexport async function save(): Promise<number> {\n  return 1;\n}\n';

it.each(["src/", ""])(
  "a route and another module import an action in an area of actions/, with the app under %j",
  (root) => {
    const files = {
      [`${root}modules/billing/actions/items/save-action.ts`]: ACTION,
      [`${root}modules/billing/index.ts`]: "export const billing = 1;\n",
      [`${root}app/billing/page.tsx`]: 'import { save } from "../../modules/billing/actions/items/save-action";\nexport const page = save;\n',
      [`${root}modules/orders/components/total.ts`]: 'import { save } from "../../billing/actions/items/save-action";\nexport const total = save;\n',
    };
    const result = cruise(files, [`${root}app`, `${root}modules`]);
    expect(result.status, result.output).toBe(0);
  },
  120_000,
);

it("an area of actions/ does not open a deeper path or a file that is not an action", () => {
  const files = {
    "src/modules/billing/actions/items/save-action.ts": ACTION,
    "src/modules/billing/actions/items/rules.ts": "export const rules = 1;\n",
    "src/modules/billing/actions/items/deep/drop-action.ts": ACTION.replace("save", "drop"),
    "src/modules/orders/components/total.ts":
      'import { rules } from "../../billing/actions/items/rules";\nimport { drop } from "../../billing/actions/items/deep/drop-action";\nexport const total = [rules, drop];\n',
  };
  const result = cruise(files, ["src/modules"]);
  expect(result.status, result.output).not.toBe(0);
  expect(result.output.match(/module-public-api/g)?.length, result.output).toBe(2);
}, 120_000);
