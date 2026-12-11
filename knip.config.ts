import type { KnipConfig } from "knip";
import { harnessKnipWorkspace } from "./tooling/harness/presets/knip.ts";

const preset = harnessKnipWorkspace({ harness: "analyse" });
const HARNESS_IMPORTS = ["@vitest/eslint-plugin", "typescript-eslint"];

export default {
  ...preset,
  // The harness, analysed here, uses these itself, so knip calls ignoring them stale.
  ignoreDependencies: preset.ignoreDependencies.filter((name) => !HARNESS_IMPORTS.includes(name)),
  entry: [
    ...preset.entry,
    "e2e/**",
    "tooling/harness/shapes/limits.ts",
    "tooling/harness/shapes/next-modules.ts",
    "tooling/harness/tools/eslint/eslint-config-runner.ts",
  ],
  // The harness's exports are a consumer's API and its tests' seams; production mode judges the application only.
  project: ["**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts,css}!", "!tooling/harness/**!"],
} satisfies KnipConfig;
