import fs from "node:fs";
import path from "node:path";
import { sessionFile, stateDir } from "./state-file.ts";

function touchedFile(root: string, sessionId: string): string {
  return path.join(stateDir(root), sessionFile("touched", sessionId));
}

/** Appends only: parallel hook processes of one session each add their lines and none overwrites another's. */
export function recordTouched(root: string, sessionId: string, paths: string[]): void {
  if (paths.length === 0) return;
  fs.appendFileSync(touchedFile(root, sessionId), paths.map((file) => `${file}\n`).join(""));
}

export function readTouched(root: string, sessionId: string): Set<string> {
  const file = touchedFile(root, sessionId);
  if (!fs.existsSync(file)) return new Set();
  return new Set(fs.readFileSync(file, "utf8").split("\n").filter(Boolean));
}

export function clearTouched(root: string, sessionId: string): void {
  fs.writeFileSync(touchedFile(root, sessionId), "");
}
