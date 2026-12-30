import type { DmlKind } from "./batches.ts";
import { WRITE_MAX_ROWS_CEILING } from "./config-rules.ts";
import { writesAcrossDatabases } from "./cross-database.ts";
import { type SqlToken, tokenizeSql } from "./sql-lexer.ts";

export {
  COMMIT_BATCH,
  type DmlKind,
  EXPECT_MISMATCH_NUMBER,
  GUARD_REFUSALS,
  guardBatch,
  IDENTITY_DRIFT_NUMBER,
  impersonateBatch,
  LOCK_TIMEOUT_NUMBER,
  ROLLBACK_BATCH,
  revertBatch,
  TRANCOUNT_CHECK,
  writeBatch,
} from "./batches.ts";

const DML_KINDS = new Set(["INSERT", "UPDATE", "DELETE", "MERGE"]);
const SET_OPS = new Set(["UNION", "INTERSECT", "EXCEPT"]);
const FORBIDDEN_WORDS = new Set(
  "OUTPUT EXEC EXECUTE CREATE ALTER DROP TRUNCATE GRANT REVOKE DENY BACKUP RESTORE DBCC SHUTDOWN KILL USE GO DECLARE BEGIN COMMIT ROLLBACK WAITFOR OPENROWSET OPENQUERY OPENDATASOURCE BULK THROW RAISERROR DISABLE ENABLE RECEIVE SEND REVERT RETURN WRITETEXT UPDATETEXT SETUSER RECONFIGURE CHECKPOINT WHILE IF GOTO PRINT SAVE OPEN FETCH CLOSE DEALLOCATE READTEXT".split(
    " ",
  ),
);

const CROSS_DATABASE_REASON =
  "cross-database-write: a write to an object named with a database part, or to an alias or common table expression over one, is not allowed; name the table with at most two parts in the target database";

export interface PreparedWrite {
  readonly ok: true;
  readonly statement: string;
  readonly kind: DmlKind;
  readonly bound: number;
  readonly terminated: boolean;
}

export type PrepareWriteResult = PreparedWrite | { readonly ok: false; readonly reason: string };

interface ScanState {
  depth: number;
  mainIndex: number;
  mainKind: DmlKind | undefined;
  updates: number;
  sets: number;
  selects: number;
  sourced: boolean;
}

function inspectDmlWord(
  state: ScanState,
  tok: SqlToken,
  prev: SqlToken | undefined,
  idx: number,
): string | undefined {
  const mergeAction =
    state.mainKind === "MERGE" &&
    prev?.kind === "word" &&
    prev.value === "THEN" &&
    tok.value !== "MERGE";
  if (state.mainKind !== undefined && !mergeAction) {
    return `only one statement is allowed; unexpected ${tok.value}`;
  }
  if (state.mainKind === undefined) {
    state.mainKind = tok.value as DmlKind;
    state.mainIndex = idx;
  }
  if (tok.value === "UPDATE") {
    state.updates += 1;
  }
  return undefined;
}

function isSetOpSelect(tokens: readonly SqlToken[], idx: number): boolean {
  const prev = tokens[idx - 1];
  if (prev?.kind !== "word") {
    return false;
  }
  if (SET_OPS.has(prev.value)) {
    return true;
  }
  const prev2 = tokens[idx - 2];
  return prev.value === "ALL" && prev2?.kind === "word" && prev2.value === "UNION";
}

function inspectSelectWord(
  state: ScanState,
  tokens: readonly SqlToken[],
  idx: number,
): string | undefined {
  if (state.selects > 0 && isSetOpSelect(tokens, idx)) {
    return undefined;
  }
  state.selects += 1;
  return state.mainKind !== "INSERT" || state.sourced || state.selects > 1
    ? "top-level SELECT is allowed only as the source of INSERT ... SELECT"
    : undefined;
}

function inspectTopWord(
  state: ScanState,
  tokens: readonly SqlToken[],
  idx: number,
): string | undefined {
  const tok = tokens[idx];
  const prev = tokens[idx - 1];
  if (tok === undefined) {
    return undefined;
  }
  if (DML_KINDS.has(tok.value)) {
    return inspectDmlWord(state, tok, prev, idx);
  }
  if (tok.value === "SET") {
    state.sets += 1;
    return state.sets > state.updates ? "SET is allowed only in an UPDATE" : undefined;
  }
  if ((tok.value === "VALUES" || tok.value === "DEFAULT") && state.mainKind === "INSERT") {
    state.sourced = true;
    return undefined;
  }
  if (tok.value === "INTO") {
    return state.selects > 0 ? "SELECT ... INTO writes a new table" : undefined;
  }
  return tok.value === "SELECT" ? inspectSelectWord(state, tokens, idx) : undefined;
}

function stepToken(state: ScanState, body: readonly SqlToken[], idx: number): string | undefined {
  const tok = body[idx];
  if (tok?.kind === "punct") {
    if (tok.value === ";") {
      return "multiple statements are not allowed";
    }
    if (tok.value === "(" || tok.value === ")") {
      state.depth += tok.value === "(" ? 1 : -1;
      return state.depth < 0 ? "unbalanced parentheses" : undefined;
    }
    return undefined;
  }
  if (tok?.kind !== "word") {
    return undefined;
  }
  if (FORBIDDEN_WORDS.has(tok.value)) {
    return `${tok.value} is not allowed in a write statement`;
  }
  return state.depth === 0 ? inspectTopWord(state, body, idx) : undefined;
}

function scanBody(
  body: readonly SqlToken[],
): { readonly state: ScanState } | { readonly reason: string } {
  const state: ScanState = {
    depth: 0,
    mainIndex: -1,
    mainKind: undefined,
    updates: 0,
    sets: 0,
    selects: 0,
    sourced: false,
  };
  for (let i = 0; i < body.length; i += 1) {
    const err = stepToken(state, body, i);
    if (err !== undefined) {
      return { reason: err };
    }
  }
  if (state.depth !== 0) {
    return { reason: "unbalanced parentheses" };
  }
  return state.mainKind === undefined
    ? { reason: "statement must be one INSERT, UPDATE, DELETE or MERGE (optionally led by WITH)" }
    : { state };
}

export function prepareWrite(sql: string, expectedRows: number): PrepareWriteResult {
  if (
    !Number.isInteger(expectedRows) ||
    expectedRows < 0 ||
    expectedRows > WRITE_MAX_ROWS_CEILING
  ) {
    return {
      ok: false,
      reason: `expectedRows must be an integer from 0 to ${WRITE_MAX_ROWS_CEILING}`,
    };
  }
  const lexed = tokenizeSql(sql);
  if ("error" in lexed) {
    return { ok: false, reason: lexed.error };
  }
  const { tokens } = lexed;
  if (tokens.length === 0) {
    return { ok: false, reason: "statement is empty" };
  }
  const last = tokens.at(-1);
  const terminated = last?.kind === "punct" && last.value === ";";
  const body = terminated ? tokens.slice(0, -1) : tokens;
  const first = body[0];
  if (
    first === undefined ||
    first.kind !== "word" ||
    !(DML_KINDS.has(first.value) || first.value === "WITH")
  ) {
    return {
      ok: false,
      reason: "only one INSERT, UPDATE, DELETE or MERGE, optionally led by WITH, is allowed",
    };
  }
  const scanned = scanBody(body);
  if ("reason" in scanned) {
    return { ok: false, reason: scanned.reason };
  }
  if (writesAcrossDatabases(body)) {
    return { ok: false, reason: CROSS_DATABASE_REASON };
  }
  const mainTok = body[scanned.state.mainIndex];
  const afterMain = body[scanned.state.mainIndex + 1];
  const kind = scanned.state.mainKind;
  if (mainTok === undefined || kind === undefined) {
    return { ok: false, reason: "missing DML verb" };
  }
  if (afterMain?.kind === "word" && afterMain.value === "TOP") {
    return { ok: false, reason: `the server sets the row bound; remove TOP from the ${kind}` };
  }
  const bound = expectedRows + 1;
  const statement = `${sql.slice(0, mainTok.end)} TOP (${bound})${sql.slice(mainTok.end)}`;
  return Object.freeze({ ok: true, statement, kind, bound, terminated });
}
