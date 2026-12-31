const GO_PAGE =
  "https://learn.microsoft.com/en-us/sql/t-sql/language-elements/sql-server-utilities-statements-go";
const SQLCMD_COMMANDS_PAGE = "https://learn.microsoft.com/en-us/sql/tools/sqlcmd/sqlcmd-commands";
const PARITY = "parity with the static refusals of the script tier this server replaces";

export interface ScriptRuleMeta {
  readonly reason: string;
  readonly basis: string;
}

export const SCRIPT_RULES = Object.freeze({
  "script-bom": Object.freeze({
    reason: "the script starts with a byte order mark; send UTF-8 text without one",
    basis: "script input is UTF-8 with no byte order mark",
  }),
  "script-not-utf8": Object.freeze({
    reason: "the script holds text that has no UTF-8 form",
    basis: "script input is UTF-8; a lone surrogate has no UTF-8 encoding",
  }),
  "script-bidi-control": Object.freeze({
    reason:
      "the script holds a Unicode bidirectional control character, which can make the text a reviewer approves read differently from the text that runs",
    basis:
      "https://nvd.nist.gov/vuln/detail/CVE-2021-42574; https://www.unicode.org/reports/tr9/ (explicit directional formatting characters)",
  }),
  "script-too-large": Object.freeze({
    reason: "the script is larger than the size cap configured for scripts",
    basis: "the cap counts UTF-8 bytes",
  }),
  "script-empty": Object.freeze({ reason: "the script holds no statement", basis: "judgment" }),
  "script-unterminated": Object.freeze({
    reason: "a string literal, delimited identifier or block comment is never closed",
    basis: "judgment: a split that cannot tell where text ends could send a separator inside it",
  }),
  "go-count": Object.freeze({
    reason: "GO with a count is not supported; write the batch out each time it should run",
    basis: `${GO_PAGE} (GO [count]); refusing rather than repeating the batch is judgment`,
  }),
  "go-line": Object.freeze({
    reason: "a GO line may hold only GO and comments",
    basis: `${GO_PAGE} (a statement cannot share the GO line; no semicolon after GO); refusing is judgment`,
  }),
  "sqlcmd-command": Object.freeze({
    reason:
      "a line starting with a colon is a sqlcmd command, and this server runs no sqlcmd commands",
    basis: `${SQLCMD_COMMANDS_PAGE}; refusing is judgment`,
  }),
  "sqlcmd-variable": Object.freeze({
    reason: "a sqlcmd scripting variable $(name) is not substituted by this server",
    basis: `${SQLCMD_COMMANDS_PAGE} (:Setvar); refusing is judgment`,
  }),
  "script-unreadable": Object.freeze({
    reason: "the batch holds text this server and SQL Server may read differently",
    basis: "judgment: the strict kernel lexer",
  }),
  "four-part-name": Object.freeze({
    reason: "a four-part name reaches a linked server",
    basis: "script tier static refusals: four-part names",
  }),
  "remote-rowset": Object.freeze({
    reason: "a remote rowset function reaches outside the registered server",
    basis: "script tier static refusals: the OPENROWSET family",
  }),
  "external-rest": Object.freeze({
    reason: "sp_invoke_external_rest_endpoint sends data to an outside endpoint",
    basis:
      "script tier static refusals: external REST; https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/sp-invoke-external-rest-endpoint-transact-sql",
  }),
  "system-procedure": Object.freeze({
    reason:
      "EXECUTE of a system or extended procedure, or of a procedure named by a variable, is not allowed",
    basis: `script tier static refusals: EXECUTE of system or extended procedures; ${GO_PAGE} (a call that is the first statement may omit EXECUTE); the SP_, XP_ and SYS matching and the variable refusal are judgment`,
  }),
  "cross-database-call": Object.freeze({
    reason:
      "a call to a procedure named with a database part is not allowed; the module check reads the target database only",
    basis:
      "judgment: the module check never reads a procedure another database holds, so a three-part call could reach transaction control it did not see; a three-part name of the target database is refused too",
  }),
  "cross-database-write": Object.freeze({
    reason:
      "a write or DDL on an object named with a database part, a sequence value drawn from one, or a synonym, view or inline function over one, is not allowed; the module check reads the target database only",
    basis:
      "judgment: the module check never reads the triggers another database holds, so a write or DDL there could fire transaction control it did not see, and a sequence value survives the rollback (https://learn.microsoft.com/sql/t-sql/functions/next-value-for-transact-sql); " +
      "targets are what INSERT, UPDATE, DELETE, MERGE, INTO, TRUNCATE TABLE and BULK INSERT name, what CREATE, ALTER or DROP TABLE, EXTERNAL TABLE, SEQUENCE or QUEUE names, " +
      "the table after ON in an INDEX, STATISTICS or TRIGGER statement, what UPDATE STATISTICS names, what CREATE SYNONYM names after FOR, the sequence after NEXT VALUE FOR, " +
      "the queue a RECEIVE reads, and the table DBCC CHECKIDENT names, inside a string too; an undelimited reserved word is never a target; " +
      "a one-part target that is a common table expression over a name with a database part, or over another such expression, counts; " +
      "an UPDATE or DELETE target also counts when it is the alias of such a name, of such an expression or of a derived table holding either, or the exposed name of such a name written with no alias, in its own query scope, " +
      "the alias read past a call's arguments, an old-style hint, FOR SYSTEM_TIME and WITH hints, and an unreserved word that may start a statement counted as both alias and exposed name; " +
      "a subquery, derived table or common table expression body is its own scope; after a FOR SYSTEM_TIME clause it cannot read, every UPDATE or DELETE target of that scope counts; " +
      "a statement ends at a semicolon, before a top-level INSERT, UPDATE, DELETE or MERGE that starts one, and before a top-level SELECT, DECLARE, PRINT, IF, EXEC, RETURN or RAISERROR after an UPDATE or DELETE, and a doubtful boundary joins two statements; " +
      "names compare upper-cased without trailing spaces; " +
      "a view, anywhere in the batch and inside CREATE SCHEMA too, or an inline table-valued function whose definition reads a table source with a database part is refused, since a later batch can write through it; " +
      "any table source of three or more parts counts, so a three-part name of the target database and a method called on a column in a FROM or APPLY entry are refused too",
  }),
  "not-in-transaction": Object.freeze({
    reason: "a statement that cannot run inside a user transaction is not allowed",
    basis: [
      "https://learn.microsoft.com/sql/t-sql/statements/alter-database-transact-sql#remarks",
      "https://learn.microsoft.com/sql/t-sql/statements/create-database-transact-sql#remarks",
      "https://learn.microsoft.com/sql/t-sql/statements/drop-database-transact-sql#limitations",
      "https://learn.microsoft.com/sql/t-sql/statements/backup-transact-sql#remarks",
      "https://learn.microsoft.com/sql/relational-databases/backup-restore/restore-a-differential-database-backup-sql-server",
      "https://learn.microsoft.com/sql/t-sql/language-elements/reconfigure-transact-sql#remarks",
    ].join(" "),
  }),
  "use-database": Object.freeze({
    reason: "USE is not allowed; a script runs in the database it targets",
    basis: PARITY,
  }),
  "dynamic-sql": Object.freeze({
    reason: "EXECUTE of a string (dynamic SQL) is not allowed",
    basis: PARITY,
  }),
  "while-goto": Object.freeze({ reason: "WHILE and GOTO are not allowed", basis: PARITY }),
  "commit-without-begin": Object.freeze({
    reason: "COMMIT without BEGIN TRAN",
    basis: `${PARITY}: counted over the whole script, a COMMIT beyond the BEGIN TRAN count would commit the server's own transaction`,
  }),
  "distributed-transaction": Object.freeze({
    reason: "BEGIN DISTRIBUTED TRANSACTION is not allowed",
    basis: PARITY,
  }),
  "statement-after-transaction-end": Object.freeze({
    reason:
      "after COMMIT or ROLLBACK, only RAISERROR, THROW, PRINT, COMMIT and ROLLBACK may follow in that batch",
    basis: `${PARITY}: after the script's own COMMIT or ROLLBACK, later statements could run outside the server transaction (https://learn.microsoft.com/sql/t-sql/language-elements/begin-transaction-transact-sql#remarks); an allow-list, so a statement no list names is refused; BEGIN, END, ELSE and IF are read as structure around allowed statements only; a later batch is not sent when the batch before it left @@TRANCOUNT below the runner's levels`,
  }),
  "module-transaction-control": Object.freeze({
    reason: "transaction control in a module body",
    basis: `${PARITY}: a module the script creates could later run its own COMMIT or ROLLBACK inside the server transaction`,
  }),
  "implicit-transactions": Object.freeze({
    reason:
      "SET IMPLICIT_TRANSACTIONS ON and SET ANSI_DEFAULTS ON are not allowed; both turn implicit transactions on",
    basis:
      "https://learn.microsoft.com/sql/t-sql/statements/set-implicit-transactions-transact-sql#remarks",
  }),
  impersonation: Object.freeze({
    reason:
      "switching the security context (EXECUTE AS LOGIN or USER, SETUSER) outside a module body is not allowed",
    basis: "a script runs as the configured write principal and does not change who it runs as",
  }),
  "server-operation": Object.freeze({
    reason: "a statement that acts on the server or reads outside data is not allowed",
    basis:
      "SHUTDOWN, KILL, BULK INSERT and external data sources, tables and file formats reach past the target database",
  }),
  dbcc: Object.freeze({
    reason:
      "only allow-listed read and check DBCC commands are allowed, without the CLEAR or REPAIR_ options",
    basis:
      "allow-list: CHECKIDENT, CHECKCONSTRAINTS, SHOW_STATISTICS, CHECKDB, CHECKTABLE, CHECKALLOC, CHECKCATALOG, USEROPTIONS, OPENTRAN, INPUTBUFFER, SQLPERF; " +
      "SQLPERF CLEAR resets server-wide statistics, which no rollback restores (https://learn.microsoft.com/sql/t-sql/database-console-commands/dbcc-sqlperf-transact-sql); " +
      "REPAIR_ options need single-user mode and can lose data (https://learn.microsoft.com/sql/t-sql/database-console-commands/dbcc-checkdb-transact-sql), so refusing them is judgment; " +
      "CHECKIDENT RESEED is rolled back with the dry run (container suite); CHECKIDENT of a variable is refused, since the table it names cannot be read (judgment)",
  }),
} as const satisfies Record<string, ScriptRuleMeta>);

export type ScriptRuleId = keyof typeof SCRIPT_RULES;

export interface ScriptRefusal {
  readonly ok: false;
  readonly rule: ScriptRuleId;
  readonly reason: string;
  readonly batch?: number;
  readonly line?: number;
}

export function refuseScript(
  rule: ScriptRuleId,
  {
    batch,
    line,
    keyword,
  }: { readonly batch?: number; readonly line?: number; readonly keyword?: string } = {},
): ScriptRefusal {
  const base = SCRIPT_RULES[rule].reason;
  return {
    ok: false,
    rule,
    reason: keyword === undefined ? base : `${base} (${keyword})`,
    ...(batch === undefined ? {} : { batch }),
    ...(line === undefined ? {} : { line }),
  };
}
