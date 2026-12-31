import {
  cteDefinitions,
  holdsRemoteSource,
  isRemoteName,
  layout,
} from "./cross-database-layout.ts";
import { remoteStandIns } from "./cross-database-standins.ts";
import { DML_WORDS, type WriteTarget, writeTargets } from "./cross-database-targets.ts";
import type { SqlToken } from "./sql-lexer.ts";
import { isPunct, isWord } from "./tokens.ts";

export { RESERVED_KEYWORDS } from "./cross-database-targets.ts";

interface StatementSpanState {
  readonly starts: number[];
  writing: boolean;
}

const DML_CONTINUES = ["THEN", "FOR", "OF", "AFTER", "BEFORE", "BULK", "GRANT", "DENY", "REVOKE"];
const AFTER_WRITE_STARTS = [
  "SELECT",
  "DECLARE",
  "PRINT",
  "IF",
  "EXEC",
  "EXECUTE",
  "RETURN",
  "RAISERROR",
];

const startsDmlStatement = (tokens: readonly SqlToken[], i: number): boolean =>
  isWord(tokens[i], ...DML_WORDS) &&
  !isWord(tokens[i - 1], ...DML_CONTINUES) &&
  !(isWord(tokens[i - 1], "ON") && isWord(tokens[i + 1], "CASCADE", "SET", "NO")) &&
  !isPunct(tokens[i - 1], ",") &&
  !isPunct(tokens[i + 1], "(") &&
  !isWord(tokens[i + 1], "JOIN");

function handleTopLevelToken(
  tokens: readonly SqlToken[],
  i: number,
  state: StatementSpanState,
  afterCte: ReadonlySet<number>,
): void {
  const t = tokens[i];
  const lastStart = state.starts.at(-1) ?? 0;
  if (isPunct(t, ";")) {
    state.starts.push(i + 1);
    state.writing = false;
  } else if (state.writing && i > lastStart && isWord(t, ...AFTER_WRITE_STARTS)) {
    state.starts.push(i);
    state.writing = false;
  } else if (startsDmlStatement(tokens, i)) {
    if (i > lastStart && !afterCte.has(i)) {
      state.starts.push(i);
    }
    state.writing = isWord(t, "UPDATE", "DELETE");
  }
}

function statementSpans(tokens: readonly SqlToken[]): [number, number][] {
  const afterCte = new Set(cteDefinitions(tokens).map(({ next }) => next));
  const state: StatementSpanState = { starts: [0], writing: false };
  let depth = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (isPunct(t, "(")) {
      depth += 1;
    } else if (isPunct(t, ")")) {
      depth -= 1;
    } else if (depth === 0) {
      handleTopLevelToken(tokens, i, state, afterCte);
    }
  }
  return state.starts.map((from, k) => [from, state.starts[k + 1] ?? tokens.length]);
}

function writesRemote(tokens: readonly SqlToken[]): boolean {
  const { ctes, scopes, scope } = remoteStandIns(tokens);
  const bound = (parts: readonly string[], at: number): boolean => {
    const scopeId = scope[at];
    const found = scopeId === undefined ? undefined : scopes.get(scopeId);
    if (found === undefined) {
      return false;
    }
    const name = parts.join(".");
    return (
      found.opaque ||
      (parts.length === 1 && found.aliases.has(name)) ||
      found.exposed.has(name) ||
      (parts.length === 2 && found.exposed.has(`.${parts[1]}`))
    );
  };
  const remote = ({ parts, at, binds }: WriteTarget): boolean =>
    isRemoteName(parts, ctes) || (binds && bound(parts, at));
  return writeTargets(tokens).some(remote);
}

function createsRemoteView(tokens: readonly SqlToken[]): boolean {
  const inline = tokens.some((t, j) => isWord(t, "RETURNS") && isWord(tokens[j + 1], "TABLE"));
  let tableAt: readonly boolean[] | undefined;
  const tables = (): readonly boolean[] => {
    tableAt ??= layout(tokens).tableAt;
    return tableAt;
  };
  return tokens.some(
    (t, i) =>
      (isWord(t, "VIEW") || (inline && isWord(t, "FUNCTION"))) &&
      isWord(tokens[i - 1], "CREATE", "ALTER") &&
      !isWord(tokens[i - 2], "GRANT", "DENY", "REVOKE") &&
      !isPunct(tokens[i - 2], ",") &&
      holdsRemoteSource(tokens, tables(), i + 1, tokens.length, new Set()),
  );
}

export const writesAcrossDatabases = (tokens: readonly SqlToken[]): boolean =>
  createsRemoteView(tokens) ||
  statementSpans(tokens).some(([from, to]) => writesRemote(tokens.slice(from, to)));
