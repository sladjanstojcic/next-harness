export interface Finding {
  rule: string;
  file: string;
  line?: number;
  message: string;
  /** Folders whose changed contents make this finding the turn's own, though its file did not change: a split by count. */
  folders?: string[];
}

export function formatFindings(findings: Finding[]): string {
  return findings.map(({ file, line, rule, message }) => `${file}:${line ?? 1} ${rule} — ${message}`).join("\n");
}
