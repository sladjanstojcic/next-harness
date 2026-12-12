export interface Finding {
  rule: string;
  file: string;
  line?: number;
  message: string;
  /** Folders whose changed contents make this finding the turn's own, though its file did not change: a split by count. */
  folders?: string[];
}

export function formatFindings(findings: Finding[]): string {
  const lockAdvice = new Set<string>();
  return findings
    .map(({ file, line, rule, message }) => {
      const location = `${file}:${line ?? 1} ${rule}`;
      if (rule === "harness-lock") {
        const advice = message.startsWith(file) ? message.slice(file.length) : message;
        if (lockAdvice.has(advice)) return location;
        lockAdvice.add(advice);
      }
      return `${location} — ${message}`;
    })
    .join("\n");
}
