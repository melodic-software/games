export type LogPathValidation =
  | { readonly ok: true; readonly entryName: string }
  | { readonly ok: false; readonly reason: string };

export interface JobLogExcerpt {
  readonly entryName: string;
  readonly jobName: string;
  readonly totalLines: number;
  readonly errorLineCount: number;
  readonly truncated: boolean;
  readonly lines: readonly string[];
}

export interface LogExcerptOptions {
  readonly tailLines: number;
  readonly stripAnsi: boolean;
}

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const ANSI_SEQUENCE_RE = new RegExp(
  `${ESC}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|[@-Z\\\\-_])`,
  "g",
);
const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;
const ERROR_SIGNAL_RE =
  /##\[error\]|\b(?:error|fatal|exception|assertionerror|failed)\b|process completed with exit code [1-9]/i;

function hasControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function stripAnsiCodes(text: string): string {
  return text.replace(ANSI_SEQUENCE_RE, "");
}

export function validateLogEntryPath(entryPath: string): LogPathValidation {
  if (entryPath.length === 0 || hasControlChar(entryPath)) {
    return { ok: false, reason: "entry path is empty or contains control characters" };
  }
  if (entryPath.startsWith("/") || entryPath.startsWith("\\") || WINDOWS_DRIVE_RE.test(entryPath)) {
    return { ok: false, reason: `entry "${entryPath}" uses an absolute path` };
  }
  if (entryPath.includes("\\")) {
    return { ok: false, reason: `entry "${entryPath}" contains backslash separator` };
  }
  const segments = entryPath.split("/");
  if (segments.some((seg) => seg.length === 0 || seg === "." || seg === "..")) {
    return { ok: false, reason: `entry "${entryPath}" contains traversal or empty segment` };
  }
  return { ok: true, entryName: entryPath };
}

function inferJobName(entryName: string): string {
  const slash = entryName.indexOf("/");
  if (slash > 0) {
    return entryName.slice(0, slash);
  }
  return entryName.replace(/\.txt$/i, "").replace(/^\d+_/, "");
}

export function extractJobLogExcerpt(
  entryName: string,
  rawText: string,
  options: LogExcerptOptions,
): JobLogExcerpt {
  const cleaned = options.stripAnsi ? stripAnsiCodes(rawText) : rawText;
  const normalized = cleaned.replace(/\r\n?/g, "\n");
  const allLines = normalized.endsWith("\n")
    ? normalized.slice(0, -1).split("\n")
    : normalized.length === 0
      ? []
      : normalized.split("\n");
  const errorLineCount = allLines.filter((line) => ERROR_SIGNAL_RE.test(line)).length;
  const limit = Math.max(1, options.tailLines);
  const truncated = allLines.length > limit;
  const lines = truncated ? allLines.slice(allLines.length - limit) : allLines;
  return {
    entryName,
    jobName: inferJobName(entryName),
    totalLines: allLines.length,
    errorLineCount,
    truncated,
    lines,
  };
}

function matchesJobName(entryName: string, jobName: string): boolean {
  const needle = jobName.trim().toLowerCase();
  if (needle.length === 0) {
    return false;
  }
  return inferJobName(entryName).trim().toLowerCase() === needle;
}

export function selectFailedLogEntries(
  entries: ReadonlyMap<string, string>,
  failedJobNames: readonly string[],
  options: LogExcerptOptions,
): readonly JobLogExcerpt[] {
  const textEntries = [...entries.entries()]
    .filter(([name]) => name.toLowerCase().endsWith(".txt"))
    .sort(([a], [b]) => a.localeCompare(b));

  if (failedJobNames.length > 0) {
    return textEntries
      .filter(([name]) => failedJobNames.some((job) => matchesJobName(name, job)))
      .map(([name, text]) => extractJobLogExcerpt(name, text, options));
  }

  const summaries = textEntries.map(([name, text]) => extractJobLogExcerpt(name, text, options));
  const errorBearing = summaries.filter((item) => item.errorLineCount > 0);
  return errorBearing.length > 0 ? errorBearing : summaries;
}
