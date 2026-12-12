import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { clearTouched, readTouched, recordTouched } from "./touched.ts";

function appendFromProcess(root: string, prefix: string, count: number): Promise<number | null> {
  const source = new URL("./touched.ts", import.meta.url).href;
  const script = `import { recordTouched } from ${JSON.stringify(source)};
for (let i = 0; i < ${count}; i++) recordTouched(${JSON.stringify(root)}, "abc123", [\`src/${prefix}-\${i}.ts\`]);`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "inherit" });
  return new Promise((resolve) => child.on("exit", resolve));
}

describe("touched paths", () => {
  it("keeps every path two concurrent appends record", async () => {
    const { root } = makeRepo();
    expect(await Promise.all([appendFromProcess(root, "first", 100), appendFromProcess(root, "second", 100)])).toEqual([0, 0]);
    const touched = readTouched(root, "abc123");
    expect(touched.size).toBe(200);
    expect(touched).toContain("src/first-99.ts");
    expect(touched).toContain("src/second-0.ts");
  });

  it("reads nothing for a session that recorded nothing, and nothing again once cleared", () => {
    const { root } = makeRepo();
    recordTouched(root, "abc123", []);
    expect(readTouched(root, "abc123")).toEqual(new Set());
    recordTouched(root, "abc123", ["src/a.ts", "src/b.ts", "src/a.ts"]);
    expect(readTouched(root, "abc123")).toEqual(new Set(["src/a.ts", "src/b.ts"]));
    clearTouched(root, "abc123");
    expect(readTouched(root, "abc123")).toEqual(new Set());
  });
});
