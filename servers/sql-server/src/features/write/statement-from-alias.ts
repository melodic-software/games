import type { SqlToken } from "../../kernel/policy/statement.ts";
import {
  groupEnd,
  isName,
  isPunct,
  isWord,
  namePart,
  readNameAt,
  skipTableHint,
} from "../../kernel/policy/tokens.ts";
import { findTopLevelToken } from "./statement-check.ts";

const FROM_CLAUSE_STOPS = new Set([
  "WHERE",
  "OPTION",
  "GROUP",
  "HAVING",
  "ORDER",
  "UNION",
  "EXCEPT",
  "INTERSECT",
  "SET",
  "WHEN",
  "VALUES",
  "OUTPUT",
]);

const ALIAS_STOPS = new Set([
  ...FROM_CLAUSE_STOPS,
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "FULL",
  "CROSS",
  "OUTER",
  "ON",
  "APPLY",
  "FROM",
  "WITH",
  "FOR",
  "AS",
  "USING",
  "INTO",
  "PIVOT",
  "UNPIVOT",
  "TABLESAMPLE",
]);

interface FromState {
  fromDepth: number;
}

function findFromClauseStart(tokens: readonly SqlToken[], startIndex: number): number {
  const k = findTopLevelToken(tokens, startIndex, (t) => isWord(t, "FROM", "WHERE", "OPTION"));
  return isWord(tokens[k], "FROM") ? k + 1 : -1;
}

function readTableAlias(
  tokens: readonly SqlToken[],
  after: number,
): { readonly aliasToken: SqlToken | undefined; readonly after: number } {
  if (isWord(tokens[after], "AS")) {
    return { aliasToken: tokens[after + 1], after: after + 2 };
  }
  const candidate = tokens[after];
  if (
    candidate !== undefined &&
    isName(candidate) &&
    (candidate.kind === "ident" || !ALIAS_STOPS.has(candidate.value))
  ) {
    return { aliasToken: candidate, after: after + 1 };
  }
  return { aliasToken: undefined, after };
}

function matchFromSourceAlias(
  text: string,
  tokens: readonly SqlToken[],
  k: number,
  aliasUpper: string,
): { readonly matched: string | undefined; readonly nextIndex: number } {
  const { parts, next } = readNameAt(tokens, k);
  if (parts.length === 0) {
    return { matched: undefined, nextIndex: k };
  }
  const sourceText = text.slice(tokens[k]?.start ?? 0, tokens[next - 1]?.end ?? 0);
  let after = isPunct(tokens[next], "(") ? groupEnd(tokens, next) : next;
  after = skipTableHint(tokens, after);
  const { aliasToken, after: afterAlias } = readTableAlias(tokens, after);
  if (aliasToken !== undefined && isName(aliasToken) && namePart(aliasToken.value) === aliasUpper) {
    return { matched: sourceText, nextIndex: afterAlias };
  }
  const finalAfter = skipTableHint(tokens, afterAlias);
  return { matched: undefined, nextIndex: Math.max(k, finalAfter - 1) };
}

function stepFromSource(
  text: string,
  tokens: readonly SqlToken[],
  k: number,
  aliasUpper: string,
  state: FromState,
): {
  readonly matched: string | undefined;
  readonly nextIndex: number;
  readonly expectSource: boolean;
} {
  if (isPunct(tokens[k], "(")) {
    if (isWord(tokens[k + 1], "SELECT")) {
      return { matched: undefined, nextIndex: groupEnd(tokens, k) - 1, expectSource: false };
    }
    state.fromDepth += 1;
    return { matched: undefined, nextIndex: k, expectSource: true };
  }
  const { matched, nextIndex } = matchFromSourceAlias(text, tokens, k, aliasUpper);
  return { matched, nextIndex, expectSource: false };
}

function stepFromConnector(
  tokens: readonly SqlToken[],
  k: number,
  state: FromState,
): { readonly nextIndex: number; readonly expectSource: boolean } {
  const t = tokens[k];
  if (isPunct(t, "(")) {
    return { nextIndex: groupEnd(tokens, k) - 1, expectSource: false };
  }
  if (isPunct(t, ")")) {
    state.fromDepth = Math.max(0, state.fromDepth - 1);
    return { nextIndex: k, expectSource: false };
  }
  const isJoin = isWord(t, "JOIN", "APPLY") || (isPunct(t, ",") && state.fromDepth === 0);
  return { nextIndex: k, expectSource: isJoin };
}

export function resolveFromAlias(
  text: string,
  tokens: readonly SqlToken[],
  startIndex: number,
  aliasUpper: string,
): string | undefined {
  const fromStart = findFromClauseStart(tokens, startIndex);
  if (fromStart === -1) {
    return undefined;
  }

  let expectSource = true;
  const state: FromState = { fromDepth: 0 };
  for (let k = fromStart; k < tokens.length; k += 1) {
    const t = tokens[k];
    if (state.fromDepth === 0 && t?.kind === "word" && FROM_CLAUSE_STOPS.has(t.value)) {
      break;
    }
    if (expectSource) {
      const step = stepFromSource(text, tokens, k, aliasUpper, state);
      if (step.matched !== undefined) {
        return step.matched;
      }
      k = step.nextIndex;
      expectSource = step.expectSource;
      continue;
    }
    const step = stepFromConnector(tokens, k, state);
    k = step.nextIndex;
    expectSource = step.expectSource;
  }
  return undefined;
}
