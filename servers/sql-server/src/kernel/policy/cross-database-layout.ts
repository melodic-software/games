import { DML_WORDS } from "./cross-database-targets.ts";
import type { SqlToken } from "./sql-lexer.ts";
import { groupEnd, isName, isPunct, isWord, namePart, readNameAt } from "./tokens.ts";

export interface TokenLayout {
  readonly scope: readonly number[];
  readonly tableAt: readonly boolean[];
}

export interface CteDefinition {
  readonly name: string;
  readonly from: number;
  readonly next: number;
}

interface LayoutLevel {
  readonly scope: number;
  inFrom: boolean;
  cases: number;
}

const FROM_ENDS = [
  "WHERE",
  "GROUP",
  "HAVING",
  "ORDER",
  "OPTION",
  "UNION",
  "EXCEPT",
  "INTERSECT",
  "SELECT",
  "SET",
  "WHEN",
  "VALUES",
  ...DML_WORDS,
];

const isFromEnd = (tokens: readonly SqlToken[], i: number, cases: number): boolean =>
  isPunct(tokens[i], ";") ||
  (isWord(tokens[i], ...FROM_ENDS) &&
    !(isWord(tokens[i], "WHEN") && cases > 0) &&
    !(isWord(tokens[i], "MERGE") && isWord(tokens[i + 1], "JOIN")));

function advanceLayoutLevel(
  tokens: readonly SqlToken[],
  i: number,
  level: LayoutLevel,
  stack: LayoutLevel[],
): LayoutLevel {
  const t = tokens[i];
  if (isPunct(t, "(")) {
    stack.push(level);
    return { scope: isWord(tokens[i + 1], "SELECT") ? i : level.scope, inFrom: false, cases: 0 };
  }
  if (isPunct(t, ")")) {
    return stack.pop() ?? { scope: -1, inFrom: false, cases: 0 };
  }
  if (isWord(t, "FROM")) {
    level.inFrom = true;
  } else if (isWord(t, "CASE")) {
    level.cases += 1;
  } else if (isWord(t, "END") && level.cases > 0) {
    level.cases -= 1;
  } else if (isFromEnd(tokens, i, level.cases)) {
    level.inFrom = false;
  }
  return level;
}

export function layout(tokens: readonly SqlToken[]): TokenLayout {
  const scope: number[] = [];
  const tableAt: boolean[] = [];
  const stack: LayoutLevel[] = [];
  let level: LayoutLevel = { scope: -1, inFrom: false, cases: 0 };
  for (let i = 0; i < tokens.length; i += 1) {
    const prev = tokens[i - 1];
    scope.push(level.scope);
    tableAt.push(
      isWord(prev, "FROM", "JOIN", "APPLY", "USING") ||
        (isPunct(prev, ",") && level.inFrom) ||
        (isPunct(prev, "(") && Boolean(tableAt[i - 1])),
    );
    level = advanceLayoutLevel(tokens, i, level, stack);
  }
  return { scope, tableAt };
}

export const isRemoteName = (parts: readonly string[], ctes: ReadonlySet<string>): boolean =>
  parts.length >= 3 || (parts.length === 1 && parts[0] !== undefined && ctes.has(parts[0]));

export function holdsRemoteSource(
  tokens: readonly SqlToken[],
  tableAt: readonly boolean[],
  from: number,
  to: number,
  ctes: ReadonlySet<string>,
): boolean {
  for (let i = from; i < to; i += 1) {
    if (!tableAt[i] || isPunct(tokens[i - 1], ".")) {
      continue;
    }
    const { parts } = readNameAt(tokens, i);
    if (isRemoteName(parts, ctes)) {
      return true;
    }
  }
  return false;
}

export function cteDefinitions(tokens: readonly SqlToken[]): CteDefinition[] {
  const found: CteDefinition[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (
      token === undefined ||
      isPunct(tokens[i - 1], ".") ||
      isPunct(tokens[i + 1], ".") ||
      !isName(token)
    ) {
      continue;
    }
    const j = isPunct(tokens[i + 1], "(") ? groupEnd(tokens, i + 1) : i + 1;
    if (isWord(tokens[j], "AS") && isPunct(tokens[j + 1], "(")) {
      found.push({ name: namePart(token.value), from: j + 2, next: groupEnd(tokens, j + 1) });
    }
  }
  return found;
}
