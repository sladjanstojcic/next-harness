import type { KnipConfig } from "knip";
import { harnessKnipWorkspace } from "./tooling/harness/presets/knip.ts";

const preset = harnessKnipWorkspace({ harness: "analyse" });

export default {
  ...preset,
  entry: [
    ...preset.entry,
    "scripts/*.ts",
    "e2e/**",
    "tooling/harness/shapes/limits.ts",
    "tooling/harness/shapes/next-modules.ts",
    "tooling/harness/tools/eslint-config-runner.ts",
  ],
  // The harness's exports are a consumer's API and its tests' seams; production mode judges the application only.
  project: ["**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts,css}!", "!tooling/harness/**!"],
} satisfies KnipConfig;
