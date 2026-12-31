import { refuseScript, type ScriptRefusal, type ScriptRuleId } from "./statement-rules-catalog.ts";

export interface ScriptBatch {
  readonly text: string;
  readonly line: number;
}

export type SplitScriptResult =
  { readonly ok: true; readonly batches: ScriptBatch[] } | ScriptRefusal;

type ScanMode = "code" | "block" | "'" | "]" | '"';

interface ScanState {
  mode: ScanMode;
  depth: number;
  openedAt: number;
}

interface SplitContext {
  readonly batches: ScriptBatch[];
  readonly state: ScanState;
  batchStart: number;
  batchLine: number;
  batchContentLines: number;
}

type LineCharStep =
  | { readonly stop: true }
  | { readonly refusal: ScriptRuleId }
  | { readonly advance: number; readonly append: string; readonly content: boolean };

const BIDI_CONTROL = /\p{Bidi_Control}/u;

function validateScriptHeader(text: unknown, maxBytes: unknown): ScriptRefusal | undefined {
  if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new TypeError("splitScript needs maxBytes as a positive integer");
  }
  if (typeof text !== "string") {
    throw new TypeError("splitScript needs the script text as a string");
  }
  if (text.startsWith("\ufeff")) {
    return refuseScript("script-bom", { batch: 0 });
  }
  if (!text.isWellFormed()) {
    return refuseScript("script-not-utf8", { batch: 0 });
  }
  if (BIDI_CONTROL.test(text)) {
    return refuseScript("script-bidi-control", { batch: 0 });
  }
  if (new TextEncoder().encode(text).length > maxBytes) {
    return refuseScript("script-too-large", { batch: 0 });
  }
  return undefined;
}

function stepBlockComment(c: string, next: string | undefined, state: ScanState): number {
  if (c === "/" && next === "*") {
    state.depth += 1;
    return 1;
  }
  if (c === "*" && next === "/") {
    state.depth -= 1;
    if (state.depth === 0) {
      state.mode = "code";
    }
    return 1;
  }
  return 0;
}

function quoteCloser(c: string): "'" | "]" | '"' | undefined {
  if (c === "'") {
    return "'";
  }
  if (c === "[") {
    return "]";
  }
  if (c === '"') {
    return '"';
  }
  return undefined;
}

function stepCodeChar(
  c: string,
  next: string | undefined,
  lineNo: number,
  state: ScanState,
): LineCharStep {
  if (c === "-" && next === "-") {
    return { stop: true };
  }
  if (c === "/" && next === "*") {
    state.mode = "block";
    state.depth = 1;
    state.openedAt = lineNo;
    return { advance: 1, append: " ", content: false };
  }
  if (c === "$" && next === "(") {
    return { refusal: "sqlcmd-variable" };
  }
  const close = quoteCloser(c);
  if (close !== undefined) {
    state.mode = close;
    state.openedAt = lineNo;
  }
  return { advance: 0, append: c, content: !/\s/u.test(c) };
}

function stepQuotedChar(
  c: string,
  next: string | undefined,
  state: ScanState,
): { readonly extra: string; readonly advance: number } {
  if (c !== state.mode) {
    return { extra: "", advance: 0 };
  }
  if (next === state.mode) {
    return { extra: c, advance: 1 };
  }
  state.mode = "code";
  return { extra: "", advance: 0 };
}

function scanLineChar(
  c: string,
  next: string | undefined,
  lineNo: number,
  state: ScanState,
): LineCharStep {
  if (state.mode === "block") {
    return { advance: stepBlockComment(c, next, state), append: "", content: false };
  }
  if (state.mode === "code") {
    return stepCodeChar(c, next, lineNo, state);
  }
  const quoted = stepQuotedChar(c, next, state);
  return { advance: quoted.advance, append: quoted.extra + c, content: !/\s/u.test(c) };
}

function scanScriptLine(
  text: string,
  lineStart: number,
  lineEnd: number,
  lineNo: number,
  state: ScanState,
):
  | { readonly refusal: ScriptRuleId }
  | { readonly residue: string; readonly lineHasContent: boolean } {
  let residue = "";
  let lineHasContent = false;
  for (let i = lineStart; i < lineEnd; i += 1) {
    const step = scanLineChar(text[i] ?? "", text[i + 1], lineNo, state);
    if ("stop" in step) {
      break;
    }
    if ("refusal" in step) {
      return { refusal: step.refusal };
    }
    residue += step.append;
    if (step.content) {
      lineHasContent = true;
    }
    i += step.advance;
  }
  return { residue, lineHasContent };
}

function classifyGoLine(
  words: string,
  startedInCode: boolean,
  mode: ScanMode,
  where: { readonly batch: number; readonly line: number },
): { readonly separator: boolean } | { readonly refusal: ScriptRefusal } {
  if (!startedInCode || !/^go(?![\p{L}\p{N}_@#$])/iu.test(words)) {
    return { separator: false };
  }
  if (/^go\s+[0-9]/iu.test(words)) {
    return { refusal: refuseScript("go-count", where) };
  }
  if (words.length > 2 || mode !== "code") {
    return { refusal: refuseScript("go-line", where) };
  }
  return { separator: true };
}

function processScriptLine(
  text: string,
  lineStart: number,
  lineEnd: number,
  lineNo: number,
  ctx: SplitContext,
): ScriptRefusal | undefined {
  const where = { batch: ctx.batches.length + 1, line: lineNo };
  const startedInCode = ctx.state.mode === "code";
  if (startedInCode && text.slice(lineStart, lineEnd).trimStart().startsWith(":")) {
    return refuseScript("sqlcmd-command", where);
  }
  const scanned = scanScriptLine(text, lineStart, lineEnd, lineNo, ctx.state);
  if ("refusal" in scanned) {
    return refuseScript(scanned.refusal, where);
  }
  const go = classifyGoLine(scanned.residue.trim(), startedInCode, ctx.state.mode, where);
  if ("refusal" in go) {
    return go.refusal;
  }
  if (go.separator) {
    if (ctx.batchContentLines > 0) {
      ctx.batches.push({ text: text.slice(ctx.batchStart, lineStart), line: ctx.batchLine });
    }
    ctx.batchStart = lineEnd + 1;
    ctx.batchLine = lineNo + 1;
    ctx.batchContentLines = 0;
  } else if (scanned.lineHasContent) {
    ctx.batchContentLines += 1;
  }
  return undefined;
}

export function splitScript(
  text: unknown,
  { maxBytes }: { readonly maxBytes?: unknown } = {},
): SplitScriptResult {
  const headerRefusal = validateScriptHeader(text, maxBytes);
  if (headerRefusal !== undefined) {
    return headerRefusal;
  }
  const source = text as string;
  const ctx: SplitContext = {
    batches: [],
    state: { mode: "code", depth: 0, openedAt: 0 },
    batchStart: 0,
    batchLine: 1,
    batchContentLines: 0,
  };

  let lineStart = 0;
  for (let lineNo = 1; lineStart <= source.length; lineNo += 1) {
    const newline = source.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? source.length : newline;
    const refusal = processScriptLine(source, lineStart, lineEnd, lineNo, ctx);
    if (refusal !== undefined) {
      return refusal;
    }
    lineStart = lineEnd + 1;
  }

  if (ctx.state.mode !== "code") {
    return refuseScript("script-unterminated", {
      batch: ctx.batches.length + 1,
      line: ctx.state.openedAt,
    });
  }
  if (ctx.batchContentLines > 0) {
    ctx.batches.push({ text: source.slice(ctx.batchStart), line: ctx.batchLine });
  }
  if (ctx.batches.length === 0) {
    return refuseScript("script-empty", { batch: 0 });
  }
  return { ok: true, batches: ctx.batches };
}
