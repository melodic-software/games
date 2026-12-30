import type { ExternalScannerPort, ProcessRunnerPort, RedactionFinding } from "../core/ports.ts";
import { fingerprintSpan } from "../core/span-redactor.ts";

const GITLEAKS_FOUND_CODE = 3;
const GITLEAKS_TIMEOUT_MS = 30_000;

interface RawGitleaksItem {
  readonly RuleID?: unknown;
  readonly StartLine?: unknown;
  readonly EndLine?: unknown;
  readonly StartColumn?: unknown;
  readonly EndColumn?: unknown;
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function utf8CodePointWidth(codePoint: number): number {
  if (codePoint <= 0x7f) {
    return 1;
  }
  if (codePoint <= 0x7ff) {
    return 2;
  }
  return codePoint <= 0xffff ? 3 : 4;
}

function advanceUtf8Bytes(text: string, lineStart: number, byteDelta: number): number {
  let pos = lineStart;
  let bytes = 0;
  while (pos < text.length && bytes < byteDelta && text.charCodeAt(pos) !== 10) {
    const codePoint = text.codePointAt(pos);
    if (codePoint === undefined) {
      break;
    }
    bytes += utf8CodePointWidth(codePoint);
    pos += codePoint > 0xffff ? 2 : 1;
  }
  return pos;
}

function toOffset(
  text: string,
  lineStarts: readonly number[],
  lineNum: number,
  column: number,
): number {
  const lineIndex = Math.max(0, Math.min(lineNum - 1, lineStarts.length - 1));
  const lineStart = lineStarts[lineIndex] ?? 0;
  const byteDelta = lineNum > 1 ? Math.max(0, column - 2) : Math.max(0, column - 1);
  return advanceUtf8Bytes(text, lineStart, byteDelta);
}

const positiveInt = (value: unknown, fallback: number, min = 1): number =>
  typeof value === "number" && value >= min ? Math.trunc(value) : fallback;

function toGitleaksFinding(
  entry: RawGitleaksItem,
  text: string,
  lineStarts: readonly number[],
): RedactionFinding {
  const ruleId =
    typeof entry.RuleID === "string" && entry.RuleID.length > 0 ? entry.RuleID : "gitleaks-secret";
  const startLine = positiveInt(entry.StartLine, 1);
  const endLine = positiveInt(entry.EndLine, startLine, startLine);
  const startCol = positiveInt(entry.StartColumn, 1);
  const endCol = positiveInt(entry.EndColumn, startCol);
  const start = toOffset(text, lineStarts, startLine, startCol);
  const end = Math.max(start, toOffset(text, lineStarts, endLine, endCol + 1));
  return {
    ruleId,
    category: "secret",
    start,
    end,
    line: startLine,
    fingerprint: fingerprintSpan(ruleId, startLine, start, end),
    source: "gitleaks",
  };
}

function parseGitleaksFindings(rawJson: string, text: string): RedactionFinding[] {
  const parsed: unknown = JSON.parse(rawJson);
  if (!Array.isArray(parsed)) {
    return [];
  }
  const lineStarts = computeLineStarts(text);
  return (parsed as readonly RawGitleaksItem[]).map((entry) =>
    toGitleaksFinding(entry, text, lineStarts),
  );
}

export function createGitleaksAdapter(
  runner: ProcessRunnerPort,
  binary = "gitleaks",
): ExternalScannerPort {
  return {
    id: "gitleaks",
    scanText: async (text: string): Promise<readonly RedactionFinding[]> => {
      const outcome = await runner.run({
        command: binary,
        args: [
          "stdin",
          "--no-banner",
          "--no-color",
          "--redact",
          "--log-level=error",
          "--report-format=json",
          "--report-path=-",
          `--exit-code=${GITLEAKS_FOUND_CODE}`,
        ],
        stdin: text,
        timeoutMs: GITLEAKS_TIMEOUT_MS,
      });
      if (outcome.missingBinary) {
        throw new Error(`Missing binary "${binary}"`);
      }
      if (outcome.exitCode === 0) {
        return [];
      }
      if (outcome.exitCode !== GITLEAKS_FOUND_CODE) {
        throw new Error(outcome.stderr.trim() || `${binary} exited with code ${outcome.exitCode}`);
      }
      const payload = outcome.stdout.trim();
      return payload.length === 0 ? [] : parseGitleaksFindings(payload, text);
    },
  };
}
