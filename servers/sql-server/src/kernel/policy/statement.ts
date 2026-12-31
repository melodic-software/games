import { type SqlToken, TokenizeError, type TokenizeOptions, tokenize } from "./sql-lexer.ts";

export { type SqlToken, type TokenizeOptions, tokenize } from "./sql-lexer.ts";

export interface StatementRefusal {
  readonly ok: false;
  readonly reason: string;
}

export type TokenizeResult =
  { readonly tokens: SqlToken[] } | { readonly refusal: StatementRefusal };

export const STATEMENT_WORDS: ReadonlySet<string> = new Set([
  "ADD",
  "ALTER",
  "BACKUP",
  "BEGIN",
  "BULK",
  "CHECKPOINT",
  "CLOSE",
  "COMMIT",
  "CREATE",
  "DBCC",
  "DEALLOCATE",
  "DECLARE",
  "DELETE",
  "DENY",
  "DROP",
  "EXEC",
  "EXECUTE",
  "GOTO",
  "GRANT",
  "IF",
  "INSERT",
  "KILL",
  "MERGE",
  "OPEN",
  "PRINT",
  "RAISERROR",
  "READTEXT",
  "RECONFIGURE",
  "RESTORE",
  "RETURN",
  "REVERT",
  "REVOKE",
  "ROLLBACK",
  "SAVE",
  "SET",
  "SETUSER",
  "SHUTDOWN",
  "TRUNCATE",
  "UPDATE",
  "UPDATETEXT",
  "USE",
  "WAITFOR",
  "WHILE",
  "WRITETEXT",
]);

export const STATEMENT_WORD_LIST: readonly string[] = Object.freeze([...STATEMENT_WORDS]);

export const REMOTE_REFUSALS: readonly (readonly [string, string])[] = [
  "OPENROWSET",
  "OPENQUERY",
  "OPENDATASOURCE",
].map((word) => [word, `${word} reaches outside the registered server`] as const);

const SET_OPERATORS = new Set(["UNION", "ALL", "EXCEPT", "INTERSECT"]);

export const isSetOperator = (t: SqlToken | undefined): boolean =>
  t?.kind === "word" && SET_OPERATORS.has(t.value);

export const refuse = (reason: string): StatementRefusal => ({ ok: false, reason });

export const isSemicolon = (t: SqlToken | undefined): boolean =>
  t?.kind === "punct" && t.value === ";";

const BATCH_REFUSAL = "only one statement is allowed; the text holds a batch of several";

export function refuseUnlessSingle(tokens: readonly SqlToken[]): StatementRefusal | undefined {
  if (tokens.length === 0) {
    return refuse("the statement is empty");
  }
  return tokens.some(isSemicolon) ? refuse(BATCH_REFUSAL) : undefined;
}

export function tokenizeOrRefuse(sql: unknown, options?: TokenizeOptions): TokenizeResult {
  try {
    return { tokens: tokenize(String(sql), options) };
  } catch (error) {
    if (error instanceof TokenizeError) {
      return { refusal: refuse(error.message) };
    }
    throw error;
  }
}
