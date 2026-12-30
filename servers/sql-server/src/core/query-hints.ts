import type { LimitsConfig } from "./config-types.ts";
import { groupEnd, isPunct, isWord, type SqlToken, tokenizeSql } from "./sql-lexer.ts";

export type QueryHintsResult =
  { readonly ok: true; readonly sql: string } | { readonly ok: false; readonly reason: string };

type HintLimits = Pick<LimitsConfig, "maxDop" | "maxGrantPercent">;

function configuredHints(limits: HintLimits): string[] {
  const hints: string[] = [];
  if (limits.maxDop !== undefined) {
    hints.push(`MAXDOP ${limits.maxDop}`);
  }
  if (limits.maxGrantPercent !== undefined) {
    hints.push(`MAX_GRANT_PERCENT = ${limits.maxGrantPercent}`);
  }
  return hints;
}

function splitTopStatements(tokens: readonly SqlToken[]): SqlToken[][] {
  const statements: SqlToken[][] = [];
  let current: SqlToken[] = [];
  let depth = 0;
  for (const tok of tokens) {
    if (isPunct(tok, "(")) {
      depth += 1;
    } else if (isPunct(tok, ")")) {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && isPunct(tok, ";")) {
      if (current.length > 0) {
        statements.push(current);
        current = [];
      }
      continue;
    }
    current.push(tok);
  }
  if (current.length > 0) {
    statements.push(current);
  }
  return statements;
}

function findTopLevelOption(tokens: readonly SqlToken[]): number {
  let depth = 0;
  let optionIdx = -1;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (isPunct(tok, "(")) {
      depth += 1;
    } else if (isPunct(tok, ")")) {
      depth -= 1;
    } else if (depth === 0 && isWord(tok, "OPTION")) {
      optionIdx = i;
    }
  }
  return optionIdx;
}

function splitOptionItems(
  sql: string,
  inner: readonly SqlToken[],
): Array<{
  readonly firstWord: string | undefined;
  readonly text: string;
}> {
  const items: Array<{ readonly firstWord: string | undefined; readonly text: string }> = [];
  let depth = 0;
  let segStart = 0;
  const pushSegment = (endExclusive: number): void => {
    const seg = inner.slice(segStart, endExclusive);
    const first = seg[0];
    const last = seg.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    items.push({
      firstWord: first.kind === "word" ? first.value : undefined,
      text: sql.slice(first.start, last.end).trim(),
    });
  };
  for (let i = 0; i < inner.length; i += 1) {
    const tok = inner[i];
    if (isPunct(tok, "(")) {
      depth += 1;
    } else if (isPunct(tok, ")")) {
      depth -= 1;
    } else if (depth === 0 && isPunct(tok, ",")) {
      pushSegment(i);
      segStart = i + 1;
    }
  }
  pushSegment(inner.length);
  return items;
}

function mergeOptionClause(
  sql: string,
  tokens: readonly SqlToken[],
  optionIdx: number,
  limits: HintLimits,
): QueryHintsResult {
  const openParen = tokens[optionIdx + 1];
  const optionTok = tokens[optionIdx];
  const firstTok = tokens[0];
  if (optionTok === undefined || firstTok === undefined || !isPunct(openParen, "(")) {
    return { ok: false, reason: "malformed OPTION clause: expected '(' after OPTION" };
  }
  const afterClose = groupEnd(tokens, optionIdx + 1);
  if (afterClose !== tokens.length || !isPunct(tokens[afterClose - 1], ")")) {
    return { ok: false, reason: "malformed OPTION clause: unbalanced or trailing tokens" };
  }
  const inner = tokens.slice(optionIdx + 2, afterClose - 1);
  const kept = splitOptionItems(sql, inner)
    .filter(({ firstWord }) => {
      if (limits.maxDop !== undefined && firstWord === "MAXDOP") {
        return false;
      }
      if (limits.maxGrantPercent !== undefined && firstWord === "MAX_GRANT_PERCENT") {
        return false;
      }
      return true;
    })
    .map(({ text }) => text);
  const merged = [...kept, ...configuredHints(limits)];
  const prefix = sql.slice(firstTok.start, optionTok.start).trimEnd();
  return { ok: true, sql: `${prefix}\nOPTION (${merged.join(", ")})` };
}

function applyToStatement(
  sql: string,
  tokens: readonly SqlToken[],
  limits: HintLimits,
): QueryHintsResult {
  const first = tokens[0];
  const last = tokens.at(-1);
  if (first === undefined || last === undefined) {
    return { ok: true, sql: "" };
  }
  const supportsOption = isWord(first, "SELECT", "WITH") || isPunct(first, "(");
  if (!supportsOption) {
    return { ok: true, sql: sql.slice(first.start, last.end) };
  }
  const optionIdx = findTopLevelOption(tokens);
  if (optionIdx >= 0) {
    return mergeOptionClause(sql, tokens, optionIdx, limits);
  }
  return {
    ok: true,
    sql: `${sql.slice(first.start, last.end)}\nOPTION (${configuredHints(limits).join(", ")})`,
  };
}

export function applyQueryHints(sql: string, limits: HintLimits): QueryHintsResult {
  if (limits.maxDop === undefined && limits.maxGrantPercent === undefined) {
    return { ok: true, sql };
  }
  const lexed = tokenizeSql(sql);
  if ("error" in lexed) {
    return { ok: false, reason: lexed.error };
  }
  const statements = splitTopStatements(lexed.tokens);
  if (statements.length === 0) {
    return { ok: true, sql };
  }
  const rewritten: string[] = [];
  for (const stmt of statements) {
    const applied = applyToStatement(sql, stmt, limits);
    if (!applied.ok) {
      return applied;
    }
    rewritten.push(applied.sql);
  }
  return { ok: true, sql: rewritten.join(";\n") };
}
