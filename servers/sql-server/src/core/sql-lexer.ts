export interface SqlToken {
  readonly kind: "word" | "punct" | "other";
  readonly value: string;
  readonly end: number;
}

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

function skipQuoted(sql: string, start: number): number | { readonly error: string } {
  const ch = sql[start];
  const close = ch === "[" ? "]" : ch;
  for (let i = start + 1; i < sql.length; i += 1) {
    if (sql[i] === close) {
      if (sql[i + 1] === close) {
        i += 1;
        continue;
      }
      return i + 1;
    }
  }
  return { error: `unterminated ${ch === "[" ? "bracketed identifier" : "quoted literal"}` };
}

type StepResult = { readonly next: number; readonly token?: SqlToken } | { readonly error: string };

function readWord(sql: string, start: number): StepResult {
  let end = start;
  while (end < sql.length && /[A-Za-z0-9_@#$]/.test(sql[end] ?? "")) {
    end += 1;
  }
  return { next: end, token: { kind: "word", value: sql.slice(start, end).toUpperCase(), end } };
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
    const end = skipQuoted(sql, i);
    return typeof end === "number"
      ? { next: end, token: { kind: "other", value: sql.slice(i, end), end } }
      : end;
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
  if (ch === "(" || ch === ")" || ch === ";") {
    return { next: i + 1, token: { kind: "punct", value: ch, end: i + 1 } };
  }
  return /[A-Za-z_@#]/.test(ch)
    ? readWord(sql, i)
    : { next: i + 1, token: { kind: "other", value: ch, end: i + 1 } };
}

export function tokenizeWriteSql(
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
