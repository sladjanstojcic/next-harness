import { mergeConfig } from "vitest/config";
import { harnessVitest } from "./tooling/harness/presets/vitest.ts";

// Each harness test can start several real tool processes in its own repository.
export default mergeConfig(harnessVitest({ passWithNoTests: false }), { test: { maxWorkers: 2, include: ["tooling/**/*.test.ts"] } });
