import fs from "node:fs";
import { runCli } from "./cli-main.ts";

process.exitCode = await runCli(process.argv.slice(2), process.cwd(), {
  readInput: () => fs.readFileSync(0, "utf8"),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
});
