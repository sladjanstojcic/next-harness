import { createHash } from "node:crypto";
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import { harnessRuleBlocks } from "./eslint-rules.ts";

const LAYOUTS = ["app", "app-root", "package", "electron", "spa", "pocketbase", "e2e", "service", "client-server"] as const;
const ALIASES = { renderer: ["@/", "@renderer/"], contract: ["@shared/", "@contract/"], paths: {} };

/**
 * The sha256 of each layout's JSON-encoded rule blocks: the first five from the code at 5602b2b, before the pocketbase
 * layout; pocketbase and e2e from 5db9446, before the service layout. Each was re-hashed when the type-test
 * (`*.test-d.ts`) block was added, the only change to any of them. service from d7a79f3, before the client-server
 * layout, and client-server as that layout was added, re-hashed when no-console was limited to src/client/ and src/shared/,
 * again when its test exemptions moved to test/** and node:test's calls became known safe, and again when it lost its
 * folder for adapter casts, and every layout re-hashed when max-lines stopped counting comments
 */
const BEFORE: Record<string, string> = {
  app: "93bda6b4e4876662d0c9d32590a6f462ccc65c591130d9fe05477cbca01ab0a5",
  "app with shadcn": "21832a295d0a5d0f0a0a29322266db4ee6ee021b74f5eac59174890e44e8a912",
  "app-root": "c0849f815c7bd3275e6923414061078faa5d1205b8ebc575890afa15b32ccddd",
  "app-root with shadcn": "880a39ee728bc143f4678bb2e96cdbbd064adf207b46dbde6dbe59655741605c",
  package: "118f2c3b0fcf3c46cf0676ab78b94ab58bb8ba7e18831e1f2c1ade9ae09fbdd1",
  "package with shadcn": "118f2c3b0fcf3c46cf0676ab78b94ab58bb8ba7e18831e1f2c1ade9ae09fbdd1",
  electron: "c5f9423fea73eea93c4270349c8d8c7827227b853c038de27f2eb56b1df71f12",
  "electron with shadcn": "c97b8be0740c04148dd52da76ee58324d550f55e86f1e64630b5444a42bb1f97",
  spa: "e4941a198180e64d93b19642a40e37451aa147ea06f8c3c525ca7f12f60297b8",
  "spa with shadcn": "6cc0b9b29475917ca91546a5122ac0995bb1521ad462d19dabac517ea5ca2f9d",
  pocketbase: "b905cfd61e1c9bd4298584be377be4f9e81ef9ba9f4d12f0ecef2bf28b6461d5",
  "pocketbase with shadcn": "b905cfd61e1c9bd4298584be377be4f9e81ef9ba9f4d12f0ecef2bf28b6461d5",
  e2e: "44cc014accf5399f1463d1f9e1a93626e42128bb228351b792ce0c9d7bfde4bf",
  "e2e with shadcn": "44cc014accf5399f1463d1f9e1a93626e42128bb228351b792ce0c9d7bfde4bf",
  "electron with aliases": "b0da3be2c8bb14c78e8e5adbe4a6c873dfe8677b9c985e07274a2bb9148ad2ac",
  service: "eb1652030dd1a0f2b0d273784446a3b854016a4bcf89ba0726dc5431a927b33c",
  "service with shadcn": "eb1652030dd1a0f2b0d273784446a3b854016a4bcf89ba0726dc5431a927b33c",
  "client-server": "ba71e586576cc961f3bca7e91f44aa8de8010c1858b9fdd9519f34482bc84ed6",
  "client-server with shadcn": "ba71e586576cc961f3bca7e91f44aa8de8010c1858b9fdd9519f34482bc84ed6",
};

const sha = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

describe("the rule blocks of each layout", () => {
  const now: Record<string, string> = {
    ...Object.fromEntries(
      LAYOUTS.flatMap((layout) => [
        [layout, sha(harnessRuleBlocks(layout))],
        [`${layout} with shadcn`, sha(harnessRuleBlocks(layout, undefined, true))],
      ]),
    ),
    "electron with aliases": sha(harnessRuleBlocks("electron", ALIASES)),
  };

  it.each(Object.keys(BEFORE))("%s stays exactly as it was", (layout) => {
    expect(now[layout], `the rule blocks of ${layout} changed`).toBe(BEFORE[layout]);
  });

  it("covers every case it hashes", () => {
    expect(Object.keys(now).sort()).toEqual(Object.keys(BEFORE).sort());
  });
});

describe("max-lines", () => {
  const [first] = harnessRuleBlocks("app");
  const lint = (code: string): string[] =>
    new Linter().verify(code, [{ rules: { "max-lines": first?.rules?.["max-lines"] ?? "off" } }]).map((message) => message.ruleId ?? "parse");
  const code = (lines: number, name = "value"): string[] =>
    Array.from({ length: lines }, (_, index) => `export const ${name}${String(index)} = ${String(index)};`);

  it("max-lines skips comments", () => {
    const commented = [...code(240), ...Array.from({ length: 20 }, () => "// why this value holds")];
    expect(lint(commented.join("\n"))).toEqual([]);
    expect(lint(code(251).join("\n"))).toEqual(["max-lines"]);
    expect(lint([...code(120), ...Array.from({ length: 11 }, () => ""), ...code(120, "total")].join("\n"))).toEqual(["max-lines"]);
  });
});
