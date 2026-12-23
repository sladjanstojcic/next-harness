import type { WorkspaceEntry } from "../../config.ts";
import type { PresetLayout } from "../../presets/eslint-rules.ts";
import { CLIENT_SERVER_PROBES } from "../../shapes/client-server/client-server.ts";
import { E2E_PROBES } from "../../shapes/e2e.ts";
import { ELECTRON_PROBES } from "../../shapes/electron/electron-vite.ts";
import { sourceProbes } from "../../shapes/next-probes.ts";
import { NODE_PROBES } from "../../shapes/node/node-service.ts";
import { PACKAGE_PROBES } from "../../shapes/package.ts";
import { POCKETBASE_PROBES } from "../../shapes/pocketbase/pocketbase.ts";
import { SCRIPTS_PROBES } from "../../shapes/scripts.ts";
import { VITE_PROBES } from "../../shapes/vite/vite-spa.ts";

/** What the preset and its check read of a workspace. */
export type PresetWorkspace = Pick<WorkspaceEntry, "path" | "shape" | "next" | "sourceRoot">;

const LAYOUTS: Partial<Record<WorkspaceEntry["shape"], PresetLayout>> = {
  package: "package",
  "electron-vite": "electron",
  "vite-spa": "spa",
  pocketbase: "pocketbase",
  e2e: "e2e",
  "node-service": "service",
  "node-client-server": "client-server",
  scripts: "scripts",
};

/** The preset layout of a workspace; a next-modules workspace without src/ is "app-root". */
export const layoutOf = (workspace: PresetWorkspace): PresetLayout =>
  LAYOUTS[workspace.shape] ?? (workspace.shape === "next-modules" && workspace.sourceRoot === "" ? "app-root" : "app");

/** The probe paths of each layout's shape, `{name}` standing for a fresh token. */
export const PRESET_PROBES: Record<PresetLayout, readonly string[]> = {
  app: sourceProbes("src/"),
  "app-root": sourceProbes(""),
  package: PACKAGE_PROBES,
  electron: ELECTRON_PROBES,
  spa: VITE_PROBES,
  pocketbase: POCKETBASE_PROBES,
  e2e: E2E_PROBES,
  service: NODE_PROBES,
  "client-server": CLIENT_SERVER_PROBES,
  scripts: SCRIPTS_PROBES,
};
