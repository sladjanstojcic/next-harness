import { CONFIG_FILE, type ShapeName, type SourceRoot } from "../config.ts";
import { nodeClientServer } from "./client-server/client-server.ts";
import { e2e } from "./e2e.ts";
import { electronVite } from "./electron/electron-vite.ts";
import { makerkitApp } from "./makerkit/makerkit-app.ts";
import { makerkitFeature } from "./makerkit/makerkit-feature.ts";
import { nextModules, nextModulesAtRoot } from "./next-modules.ts";
import { nodeService } from "./node/node-service.ts";
import { packageShape } from "./package.ts";
import { pocketbase } from "./pocketbase/pocketbase.ts";
import { scripts } from "./scripts.ts";
import type { Shape } from "./shape.ts";
import { drizzle } from "./database/drizzle.ts";
import { supabase } from "./database/supabase.ts";
import { viteSpa } from "./vite/vite-spa.ts";

const SHAPES: Partial<Record<ShapeName, Shape>> = {
  "next-modules": nextModules,
  package: packageShape,
  "electron-vite": electronVite,
  "makerkit-app": makerkitApp,
  "makerkit-feature": makerkitFeature,
  supabase,
  drizzle,
  e2e,
  "vite-spa": viteSpa,
  pocketbase,
  "node-service": nodeService,
  "node-client-server": nodeClientServer,
  scripts,
};

/** A next-modules workspace whose source root is its own top gets that shape's root layout. */
export function shapeOf(name: ShapeName, sourceRoot: SourceRoot = "src/"): Shape {
  const shape = name === "next-modules" && sourceRoot === "" ? nextModulesAtRoot : SHAPES[name];
  if (shape === undefined) throw new Error(`${CONFIG_FILE}: shape "${name}" is not implemented yet`);
  return shape;
}
