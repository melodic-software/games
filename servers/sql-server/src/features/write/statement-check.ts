import { writesAcrossDatabases } from "../../kernel/policy/cross-database.ts";
import {
  isSemicolon,
  isSetOperator,
  REMOTE_REFUSALS,
  refuse,
  refuseUnlessSingle,
  type SqlToken,
  STATEMENT_WORDS,
  type StatementRefusal,
  tokenizeOrRefuse,
} from "../../kernel/policy/statement.ts";
import { isPunct } from "../../kernel/policy/tokens.ts";

export type WriteStatementCheck =
  { readonly ok: true; readonly terminated: boolean } | StatementRefusal;

const DML_WORDS = new Set<string>(["INSERT", "UPDATE", "DELETE", "MERGE"]);

const WRITE_STATEMENT_WORDS = new Set<string>([
  ...[...STATEMENT_WORDS].filter((word) => !DML_WORDS.has(word) && word !== "SET"),
  "DISABLE",
  "ENABLE",
  "RECEIVE",
  "SEND",
  "THROW",
]);

const WRITE_REFUSALS = new Map<string, string>([
  ["OUTPUT", "an OUTPUT clause returns rows; the write tool returns only the row count"],
  ...REMOTE_REFUSALS,
]);

const CROSS_DATABASE_REFUSAL =
  "cross-database-write: a write to an object named with a database part, or to an alias or common table expression over one, is not allowed; name the table with at most two parts in the target database";

interface WriteScanState {
  depth: number;
  main: string | undefined;
  updates: number;
  sets: number;
  selects: number;
  sourced: boolean;
}

function checkDmlWord(
  state: WriteScanState,
  t: SqlToken,
  prev: SqlToken | undefined,
): string | undefined {
  const mergeAction =
    state.main === "MERGE" && prev?.kind === "word" && prev.value === "THEN" && t.value !== "MERGE";
  if (state.main !== undefined && !mergeAction) {
    return `only one statement is allowed; a second ${t.value} follows the first`;
  }
  state.main ??= t.value;
  if (t.value === "UPDATE") {
    state.updates += 1;
  }
  return undefined;
}

function checkSelectWord(state: WriteScanState, prev: SqlToken | undefined): string | undefined {
  if (isSetOperator(prev)) {
    return undefined;
  }
  state.selects += 1;
  if (state.main !== "INSERT" || state.sourced || state.selects > 1) {
    return "a top-level SELECT is allowed only once, as the source of INSERT ... SELECT";
  }
  return undefined;
}

function checkTopLevelWriteWord(
  state: WriteScanState,
  t: SqlToken,
  prev: SqlToken | undefined,
): string | undefined {
  if (DML_WORDS.has(t.value)) {
    return checkDmlWord(state, t, prev);
  }
  if (t.value === "SET") {
    state.sets += 1;
    return state.sets > state.updates ? "SET is allowed only in an UPDATE" : undefined;
  }
  if (t.value === "VALUES" || t.value === "DEFAULT") {
    if (state.main === "INSERT") {
      state.sourced = true;
    }
    return undefined;
  }
  if (t.value === "INTO") {
    return state.selects > 0 ? "SELECT ... INTO writes a new table" : undefined;
  }
  if (t.value === "SELECT") {
    return checkSelectWord(state, prev);
  }
  return undefined;
}

function stepWritePunct(state: WriteScanState, t: SqlToken): string | undefined {
  if (t.value === "(") {
    state.depth += 1;
  }
  if (t.value === ")") {
    state.depth -= 1;
  }
  return state.depth < 0 ? "unbalanced parentheses" : undefined;
}

function stepWriteToken(
  state: WriteScanState,
  tokens: readonly SqlToken[],
  k: number,
): string | undefined {
  const t = tokens[k];
  if (t === undefined) {
    return undefined;
  }
  if (t.kind === "punct") {
    return stepWritePunct(state, t);
  }
  if (t.kind !== "word") {
    return undefined;
  }
  if (WRITE_STATEMENT_WORDS.has(t.value)) {
    return `${t.value} is not allowed: only one write statement may run`;
  }
  if (WRITE_REFUSALS.has(t.value)) {
    return WRITE_REFUSALS.get(t.value);
  }
  if (state.depth > 0) {
    return undefined;
  }
  return checkTopLevelWriteWord(state, t, tokens[k - 1]);
}

function scanWriteTokens(tokens: readonly SqlToken[]): string | undefined {
  const state: WriteScanState = {
    depth: 0,
    main: undefined,
    updates: 0,
    sets: 0,
    selects: 0,
    sourced: false,
  };
  for (let k = 0; k < tokens.length; k += 1) {
    const reason = stepWriteToken(state, tokens, k);
    if (reason !== undefined) {
      return reason;
    }
  }
  if (state.depth !== 0) {
    return "unbalanced parentheses";
  }
  if (state.main === undefined) {
    return "a WITH must lead an INSERT, UPDATE, DELETE or MERGE";
  }
  return undefined;
}

export function checkWriteStatement(sql: unknown): WriteStatementCheck {
  const tokenized = tokenizeOrRefuse(sql);
  if ("refusal" in tokenized) {
    return tokenized.refusal;
  }
  const { tokens } = tokenized;
  const terminated = isSemicolon(tokens.at(-1));
  if (terminated) {
    tokens.pop();
  }
  const notSingle = refuseUnlessSingle(tokens);
  if (notSingle) {
    return notSingle;
  }
  const first = tokens[0];
  if (
    first === undefined ||
    first.kind !== "word" ||
    !(DML_WORDS.has(first.value) || first.value === "WITH")
  ) {
    return refuse("only one INSERT, UPDATE, DELETE or MERGE, optionally led by WITH, is allowed");
  }
  const reason = scanWriteTokens(tokens);
  if (reason !== undefined) {
    return refuse(reason);
  }
  if (writesAcrossDatabases(tokens)) {
    return refuse(CROSS_DATABASE_REFUSAL);
  }
  return { ok: true, terminated };
}

export function lex(text: string): SqlToken[] {
  const tokenized = tokenizeOrRefuse(text, { strict: true });
  return "tokens" in tokenized ? tokenized.tokens : [];
}

const sameTokens = (a: readonly SqlToken[], b: readonly SqlToken[]): boolean =>
  a.length === b.length && a.every((t, k) => t.kind === b[k]?.kind && t.value === b[k]?.value);

export function place(
  text: string,
  tokens: readonly SqlToken[],
  index: number,
  inserted: readonly SqlToken[],
  { offset, insert }: { readonly offset: number; readonly insert: string },
): string | undefined {
  const expected = [...tokens.slice(0, index), ...inserted, ...tokens.slice(index)];
  const candidate = text.slice(0, offset) + insert + text.slice(offset);
  const tokenized = tokenizeOrRefuse(candidate, { strict: true });
  return "tokens" in tokenized && sameTokens(tokenized.tokens, expected) ? candidate : undefined;
}

export function findTopLevelToken(
  body: readonly SqlToken[],
  start: number,
  predicate: (token: SqlToken) => boolean,
): number {
  let depth = 0;
  for (let k = start; k < body.length; k += 1) {
    const token = body[k];
    if (token === undefined) {
      continue;
    }
    if (isPunct(token, "(")) {
      depth += 1;
    } else if (isPunct(token, ")")) {
      depth -= 1;
    } else if (depth === 0 && predicate(token)) {
      return k;
    }
  }
  return body.length;
}

export function mainWordIndex(tokens: readonly SqlToken[]): number {
  const k = findTopLevelToken(tokens, 0, (t) => t.kind === "word" && DML_WORDS.has(t.value));
  return k === tokens.length ? -1 : k;
}
