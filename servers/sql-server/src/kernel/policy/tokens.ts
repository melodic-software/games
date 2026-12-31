import type { SqlToken } from "./sql-lexer.ts";

export interface ReadNameResult {
  readonly parts: string[];
  readonly next: number;
}

export type SkipResult = { readonly next: number } | { readonly bad: SqlToken | undefined };

type ExpressionStep =
  { readonly next: number; readonly operand: boolean } | { readonly bad: SqlToken | undefined };

export const isName = (t: SqlToken | undefined): boolean =>
  t?.kind === "ident" || (t?.kind === "word" && !t.value.startsWith("@"));

export const isVariable = (t: SqlToken | undefined): boolean =>
  t?.kind === "word" && t.value.startsWith("@");

export const isPunct = (t: SqlToken | undefined, value: string): boolean =>
  t?.kind === "punct" && t.value === value;

export const isWord = (t: SqlToken | undefined, ...values: readonly string[]): boolean =>
  t?.kind === "word" && values.includes(t.value);

export const namePart = (value: string): string => value.toUpperCase().replace(/ +$/u, "");

export function readNameAt(tokens: readonly SqlToken[], start: number): ReadNameResult {
  const first = tokens[start];
  if (first === undefined || !isName(first)) {
    return { parts: [], next: start };
  }
  const parts = [namePart(first.value)];
  let i = start + 1;
  while (isPunct(tokens[i], ".")) {
    const candidate = tokens[i + 1];
    if (candidate !== undefined && isName(candidate)) {
      parts.push(namePart(candidate.value));
      i += 2;
    } else if (isPunct(candidate, ".")) {
      parts.push("");
      i += 1;
    } else {
      break;
    }
  }
  return { parts, next: i };
}

export const readName = (tokens: readonly SqlToken[], start: number): string[] =>
  readNameAt(tokens, start).parts;

export const quoteIdent = (name: unknown): string => `[${String(name).replaceAll("]", "]]")}]`;

export function groupEnd(tokens: readonly SqlToken[], i: number): number {
  let depth = 0;
  for (let j = i; j < tokens.length; j += 1) {
    if (isPunct(tokens[j], "(")) {
      depth += 1;
    } else if (isPunct(tokens[j], ")")) {
      depth -= 1;
    }
    if (depth === 0) {
      return j + 1;
    }
  }
  return tokens.length;
}

export function skipTop(tokens: readonly SqlToken[], i: number): number {
  if (!isWord(tokens[i], "TOP") || !isPunct(tokens[i + 1], "(")) {
    return i;
  }
  const next = groupEnd(tokens, i + 1);
  return isWord(tokens[next], "PERCENT") ? next + 1 : next;
}

export const skipTableHint = (tokens: readonly SqlToken[], i: number): number =>
  isWord(tokens[i], "WITH") && isPunct(tokens[i + 1], "(") ? groupEnd(tokens, i + 1) : i;

const OPERATOR_PUNCT = ["+", "-", "*", "/", "%", "=", "<", ">", "!", "&", "|", "^", "~"];
const OPERATOR_WORDS = ["AND", "OR", "LIKE", "IN", "BETWEEN", "ESCAPE", "NOT"];

export function skipGroup(tokens: readonly SqlToken[], i: number): SkipResult {
  let depth = 0;
  for (let j = i; j < tokens.length; j += 1) {
    if (isPunct(tokens[j], "(")) {
      depth += 1;
    } else if (isPunct(tokens[j], ")")) {
      depth -= 1;
    } else if (isWord(tokens[j], "NEXT")) {
      return { bad: tokens[j] };
    }
    if (depth === 0) {
      return { next: j + 1 };
    }
  }
  return { bad: tokens[i] };
}

function skipCase(tokens: readonly SqlToken[], i: number): SkipResult {
  let depth = 0;
  for (let j = i; j < tokens.length; j += 1) {
    if (isWord(tokens[j], "CASE")) {
      depth += 1;
    } else if (isWord(tokens[j], "END")) {
      depth -= 1;
    } else if (isWord(tokens[j], "NEXT")) {
      return { bad: tokens[j] };
    }
    if (depth === 0) {
      return { next: j + 1 };
    }
  }
  return { bad: tokens[i] };
}

const isUnaryOperator = (t: SqlToken): boolean =>
  (t.kind === "punct" && OPERATOR_PUNCT.includes(t.value)) || isWord(t, "NOT", "EXISTS");

const isBinaryOperator = (t: SqlToken | undefined): boolean =>
  t !== undefined &&
  ((t.kind === "punct" && OPERATOR_PUNCT.includes(t.value) && t.value !== "~") ||
    isWord(t, ...OPERATOR_WORDS));

function skipNameAndCall(tokens: readonly SqlToken[], i: number, t: SqlToken): ExpressionStep {
  let next = i + (isWord(t, "N") && tokens[i + 1]?.kind === "string" ? 2 : 1);
  while (isPunct(tokens[next], ".") && isName(tokens[next + 1])) {
    next += 2;
  }
  if (isPunct(tokens[next], "(") && (t.kind === "word" || t.kind === "ident")) {
    const call = skipGroup(tokens, next);
    if ("bad" in call) {
      return call;
    }
    next = call.next;
  }
  return { next, operand: false };
}

function skipOperand(tokens: readonly SqlToken[], i: number): ExpressionStep {
  const t = tokens[i];
  if (t === undefined || isWord(t, "NEXT")) {
    return { bad: t ?? tokens[i - 1] };
  }
  if (isPunct(t, "(") || isWord(t, "CASE")) {
    const group = isWord(t, "CASE") ? skipCase(tokens, i) : skipGroup(tokens, i);
    return "bad" in group ? group : { next: group.next, operand: false };
  }
  if (isUnaryOperator(t)) {
    return { next: i + 1, operand: true };
  }
  if (t.kind === "punct") {
    return { bad: t };
  }
  return skipNameAndCall(tokens, i, t);
}

function skipAfterOperand(tokens: readonly SqlToken[], i: number): ExpressionStep | undefined {
  const t = tokens[i];
  if (isBinaryOperator(t)) {
    return { next: i + 1, operand: true };
  }
  if (isWord(t, "IS")) {
    const next = i + (isWord(tokens[i + 1], "NOT") ? 2 : 1);
    if (!isWord(tokens[next], "NULL")) {
      return { bad: tokens[next] ?? t };
    }
    return { next: next + 1, operand: false };
  }
  return undefined;
}

export function skipExpression(tokens: readonly SqlToken[], i: number): SkipResult {
  let cursor = i;
  let operand = true;
  for (;;) {
    const step: ExpressionStep | undefined = operand
      ? skipOperand(tokens, cursor)
      : skipAfterOperand(tokens, cursor);
    if (step === undefined) {
      return { next: cursor };
    }
    if ("bad" in step) {
      return step;
    }
    cursor = step.next;
    operand = step.operand;
  }
}
