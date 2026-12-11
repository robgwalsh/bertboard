/** What ca65 and ld65 report, read from their output. */

export type Severity = "error" | "warning" | "note";

/** One message from the tools. */
export interface Diagnostic {
  readonly severity: Severity;
  /** The file it is about, as the tools name it, if any. */
  readonly file: string | undefined;
  /** The line, counted from 1, if it is about one. */
  readonly line: number | undefined;
  readonly message: string;
}

const SEVERITIES: Readonly<Record<string, Severity>> = {
  Note: "note",
  Warning: "warning",
  Error: "error",
  "Fatal error": "error",
  "Internal error": "error",
};

/** `megablast.s:12: Error: Symbol 'foo' is undefined` */
const AT_LINE = /^(.+?):(\d+): (Note|Warning|Error|Fatal error|Internal error): (.*)$/;
/** `ld65: Error: Cannot open 'x.cfg'`, or `ca65: Cannot open input file 'x.s'` */
const FROM_TOOL = /^(?:ca65|ld65): (?:(Note|Warning|Error|Fatal error|Internal error): )?(.*)$/;
/** `Internal assembler error: ...` */
const INTERNAL = /^Internal \w+ error: (.*)$/;

/**
 * Reads the diagnostics out of the tools' output, in order. Each is one line:
 * where (a file and line, or the tool's name), its severity, and the message.
 */
export function parseDiagnostics(output: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const line of output.split(/\r?\n/)) {
    const atLine = AT_LINE.exec(line);
    if (atLine !== null) {
      const [, file = "", number = "", severity = "", message = ""] = atLine;
      diagnostics.push({
        severity: SEVERITIES[severity] ?? "error",
        file,
        line: Number(number),
        message,
      });
      continue;
    }
    const fromTool = FROM_TOOL.exec(line);
    if (fromTool !== null) {
      const [, severity = "Error", message = ""] = fromTool;
      diagnostics.push({
        severity: SEVERITIES[severity] ?? "error",
        file: undefined,
        line: undefined,
        message,
      });
      continue;
    }
    const internal = INTERNAL.exec(line);
    if (internal !== null) {
      diagnostics.push({
        severity: "error",
        file: undefined,
        line: undefined,
        message: line,
      });
    }
  }
  return diagnostics;
}
