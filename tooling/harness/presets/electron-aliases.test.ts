import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../testing/temp-repo.ts";
import { DEFAULT_ALIASES, electronAliases } from "./electron-aliases.ts";

const json = (value: unknown): string => `${JSON.stringify(value)}\n`;

describe("electronAliases", () => {
  it("keeps electron-vite's two aliases without a readable tsconfig", () => {
    expect(electronAliases(ts, makeRepo().root)).toEqual(DEFAULT_ALIASES);
  });

  it("joins the paths of a solution tsconfig's references and finds the renderer and contract prefixes", () => {
    const { root } = makeRepo({
      "tsconfig.json": json({ files: [], references: [{ path: "./tsconfig.node.json" }, { path: "./tsconfig.web.json" }] }),
      "tsconfig.node.json": json({ compilerOptions: { composite: true, paths: { "@shared/*": ["src/shared/*"] } } }),
      "tsconfig.web.json": json({
        compilerOptions: {
          composite: true,
          baseUrl: ".",
          paths: { "@renderer/*": ["src/renderer/src/*"], "@shared/*": ["src/shared/*"], "@assets": ["src/renderer/src/assets"] },
        },
      }),
    });
    const aliases = electronAliases(ts, root);
    expect(aliases.renderer).toEqual(["@renderer/"]);
    expect(aliases.contract).toEqual(["@shared/"]);
    expect(aliases.paths["@shared/*"]).toEqual([path.join(root, "src/shared/*")]);
    expect(aliases.paths["@assets"]).toEqual([path.join(root, "src/renderer/src/assets")]);
  });

  it("keeps electron-vite's two aliases when the TypeScript module given cannot parse a tsconfig", () => {
    const { root } = makeRepo({ "tsconfig.json": json({ compilerOptions: { paths: { "@ui/*": ["src/renderer/src/*"] } } }) });
    expect(electronAliases({}, root)).toEqual(DEFAULT_ALIASES);
  });

  it("gives an alias whose targets are not a list no target", () => {
    const { root } = makeRepo({ "tsconfig.json": json({ compilerOptions: { paths: { "@ui/*": "src/renderer/src/*" } } }) });
    expect(electronAliases(ts, root)).toEqual({ ...DEFAULT_ALIASES, paths: { "@ui/*": [] } });
  });

  it("keeps the default prefix of a side no alias points into", () => {
    const { root } = makeRepo({ "tsconfig.json": json({ compilerOptions: { paths: { "@ui/*": ["src/renderer/src/*"] } } }) });
    expect(electronAliases(ts, root)).toMatchObject({ renderer: ["@ui/"], contract: ["@shared/"] });
  });
});
