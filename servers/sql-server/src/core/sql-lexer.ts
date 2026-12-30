export interface SqlToken {
  readonly kind: "word" | "ident" | "string" | "punct" | "other";
  readonly value: string;
  readonly start: number;
  readonly end: number;
}

const PUNCT_CHARS = new Set(["(", ")", ";", ".", ","]);

function skipBlockComment(sql: string, start: number): number | { readonly error: string } {
  let depth = 1;
  let i = start + 2;
  while (i < sql.length && depth > 0) {
    if (sql[i] === "/" && sql[i + 1] === "*") {
      depth += 1;
      i += 2;
    } else if (sql[i] === "*" && sql[i + 1] === "/") {
      depth -= 1;
      i += 2;
    } else {
      i += 1;
    }
  }
  return depth === 0 ? i : { error: "unterminated block comment" };
}

function readDelimited(
  sql: string,
  start: number,
): { readonly value: string; readonly end: number } | { readonly error: string } {
  const ch = sql[start];
  const close = ch === "[" ? "]" : ch;
  let value = "";
  for (let i = start + 1; i < sql.length; i += 1) {
    if (sql[i] === close) {
      if (sql[i + 1] === close) {
        value += close;
        i += 1;
        continue;
      }
      return { value, end: i + 1 };
    }
    value += sql[i];
  }
  return { error: `unterminated ${ch === "[" ? "bracketed identifier" : "quoted literal"}` };
}

type StepResult = { readonly next: number; readonly token?: SqlToken } | { readonly error: string };

function readWord(sql: string, start: number): StepResult {
  let end = start;
  while (end < sql.length && /[A-Za-z0-9_@#$]/.test(sql[end] ?? "")) {
    end += 1;
  }
  return {
    next: end,
    token: { kind: "word", value: sql.slice(start, end).toUpperCase(), start, end },
  };
}

function skipLineComment(sql: string, start: number): number {
  let i = start + 2;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029") {
      return i + 1;
    }
    i += 1;
  }
  return sql.length;
}

function stepCommentOrQuote(sql: string, i: number, ch: string): StepResult | undefined {
  if (ch === "-" && sql[i + 1] === "-") {
    return { next: skipLineComment(sql, i) };
  }
  if (ch === "/" && sql[i + 1] === "*") {
    const end = skipBlockComment(sql, i);
    return typeof end === "number" ? { next: end } : end;
  }
  if (ch === "'" || ch === '"' || ch === "[") {
    const parsed = readDelimited(sql, i);
    if ("error" in parsed) {
      return parsed;
    }
    return {
      next: parsed.end,
      token: {
        kind: ch === "'" ? "string" : "ident",
        value: parsed.value,
        start: i,
        end: parsed.end,
      },
    };
  }
  return undefined;
}

function stepLexer(sql: string, i: number): StepResult {
  const ch = sql[i] ?? "";
  if (/\s/.test(ch)) {
    return { next: i + 1 };
  }
  const skipped = stepCommentOrQuote(sql, i, ch);
  if (skipped !== undefined) {
    return skipped;
  }
  if (PUNCT_CHARS.has(ch)) {
    return { next: i + 1, token: { kind: "punct", value: ch, start: i, end: i + 1 } };
  }
  return /[A-Za-z_@#]/.test(ch)
    ? readWord(sql, i)
    : { next: i + 1, token: { kind: "other", value: ch, start: i, end: i + 1 } };
}

export function tokenizeSql(
  sql: string,
): { readonly tokens: SqlToken[] } | { readonly error: string } {
  const tokens: SqlToken[] = [];
  let i = 0;
  while (i < sql.length) {
    const step = stepLexer(sql, i);
    if ("error" in step) {
      return step;
    }
    if (step.token !== undefined) {
      tokens.push(step.token);
    }
    i = step.next;
  }
  return { tokens };
}

export const isWord = (tok: SqlToken | undefined, ...values: readonly string[]): boolean =>
  tok?.kind === "word" && values.includes(tok.value);

export const isPunct = (tok: SqlToken | undefined, value: string): boolean =>
  tok?.kind === "punct" && tok.value === value;

export const isName = (tok: SqlToken | undefined): boolean =>
  tok?.kind === "ident" || (tok?.kind === "word" && !tok.value.startsWith("@"));

export const namePart = (value: string): string => value.toUpperCase().replace(/ +$/u, "");

export function readNameAt(
  tokens: readonly SqlToken[],
  start: number,
): { readonly parts: string[]; readonly next: number } {
  const first = tokens[start];
  if (first === undefined || !isName(first)) {
    return { parts: [], next: start };
  }
  const parts = [namePart(first.value)];
  let i = start + 1;
  while (isPunct(tokens[i], ".")) {
    const afterDot = tokens[i + 1];
    if (afterDot !== undefined && isName(afterDot)) {
      parts.push(namePart(afterDot.value));
      i += 2;
    } else if (isPunct(afterDot, ".")) {
      parts.push("");
      i += 1;
    } else {
      break;
    }
  }
  return { parts, next: i };
}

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
