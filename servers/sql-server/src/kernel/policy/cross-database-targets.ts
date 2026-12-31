import type { SqlToken } from "./sql-lexer.ts";
import {
  isPunct,
  isWord,
  namePart,
  readName,
  readNameAt,
  skipTableHint,
  skipTop,
} from "./tokens.ts";

export interface WriteTarget {
  readonly parts: readonly string[];
  readonly at: number;
  readonly binds: boolean;
}

type AddTarget = (start: number, at: number, binds?: boolean) => void;
type PushTarget = (parts: readonly string[], at: number, binds?: boolean) => void;

export const RESERVED_KEYWORDS: ReadonlySet<string> = new Set(
  `ADD EXTERNAL PROCEDURE ALL FETCH PUBLIC ALTER FILE RAISERROR AND FILLFACTOR READ ANY FOR READTEXT AS FOREIGN RECONFIGURE
  ASC FREETEXT REFERENCES AUTHORIZATION FREETEXTTABLE REPLICATION BACKUP FROM RESTORE BEGIN FULL RESTRICT BETWEEN FUNCTION
  RETURN BREAK GOTO REVERT BROWSE GRANT REVOKE BULK GROUP RIGHT BY HAVING ROLLBACK CASCADE HOLDLOCK ROWCOUNT CASE IDENTITY
  ROWGUIDCOL CHECK IDENTITY_INSERT RULE CHECKPOINT IDENTITYCOL SAVE CLOSE IF SCHEMA CLUSTERED IN SECURITYAUDIT COALESCE INDEX
  SELECT COLLATE INNER SEMANTICKEYPHRASETABLE COLUMN INSERT SEMANTICSIMILARITYDETAILSTABLE COMMIT INTERSECT
  SEMANTICSIMILARITYTABLE COMPUTE INTO SESSION_USER CONSTRAINT IS SET CONTAINS JOIN SETUSER CONTAINSTABLE KEY SHUTDOWN
  CONTINUE KILL SOME CONVERT LEFT STATISTICS CREATE LIKE SYSTEM_USER CROSS LINENO TABLE CURRENT LOAD TABLESAMPLE CURRENT_DATE
  MERGE TEXTSIZE CURRENT_TIME NATIONAL THEN CURRENT_TIMESTAMP NOCHECK TO CURRENT_USER NONCLUSTERED TOP CURSOR NOT TRAN
  DATABASE NULL TRANSACTION DBCC NULLIF TRIGGER DEALLOCATE OF TRUNCATE DECLARE OFF TRY_CONVERT DEFAULT OFFSETS TSEQUAL DELETE
  ON UNION DENY OPEN UNIQUE DESC OPENDATASOURCE UNPIVOT DISK OPENQUERY UPDATE DISTINCT OPENROWSET UPDATETEXT DISTRIBUTED
  OPENXML USE DOUBLE OPTION USER DROP OR VALUES DUMP ORDER VARYING ELSE OUTER VIEW END OVER WAITFOR ERRLVL PERCENT WHEN
  ESCAPE PIVOT WHERE EXCEPT PLAN WHILE EXEC PRECISION WITH EXECUTE PRIMARY EXISTS PRINT WRITETEXT EXIT PROC`.split(
    /\s+/u,
  ),
);

export const DML_WORDS: readonly string[] = ["INSERT", "UPDATE", "DELETE", "MERGE"];

const DDL_KINDS = ["TABLE", "SEQUENCE", "QUEUE"];
const DDL_VERBS = ["CREATE", "ALTER", "DROP", "TRUNCATE"];

function readNameList(
  tokens: readonly SqlToken[],
  start: number,
): { readonly starts: number[]; readonly next: number } {
  const starts: number[] = [];
  let i = start;
  for (;;) {
    starts.push(i);
    const { next } = readNameAt(tokens, i);
    if (!isPunct(tokens[next], ",")) {
      return { starts, next };
    }
    i = next + 1;
  }
}

const quotedNameParts = (t: SqlToken | undefined): string[] =>
  t?.kind === "string" || t?.kind === "ident" ? t.value.split(".").map(namePart) : [];

const isDdlTarget = (tokens: readonly SqlToken[], i: number): boolean =>
  isWord(tokens[i], ...DDL_KINDS) &&
  (isWord(tokens[i - 1], ...DDL_VERBS) ||
    (isWord(tokens[i], "TABLE") &&
      isWord(tokens[i - 1], "EXTERNAL") &&
      isWord(tokens[i - 2], ...DDL_VERBS)));

const skipIfExists = (tokens: readonly SqlToken[], i: number): number =>
  isWord(tokens[i], "IF") && isWord(tokens[i + 1], "EXISTS") ? i + 2 : i;

function collectIndexTargets(tokens: readonly SqlToken[], i: number, add: AddTarget): void {
  let j = skipIfExists(tokens, i + 1);
  for (;;) {
    const on = isWord(tokens[j], "ON") ? j : readNameList(tokens, j).next;
    if (!isWord(tokens[on], "ON")) {
      break;
    }
    add(on + 1, i);
    const { next } = readNameAt(tokens, on + 1);
    const after = skipTableHint(tokens, next);
    if (!isPunct(tokens[after], ",")) {
      break;
    }
    j = after + 1;
  }
}

function collectReceiveTarget(tokens: readonly SqlToken[], i: number, add: AddTarget): void {
  for (let j = i + 1, depth = 0; j < tokens.length && depth >= 0; j += 1) {
    if (isPunct(tokens[j], "(")) {
      depth += 1;
    } else if (isPunct(tokens[j], ")")) {
      depth -= 1;
    } else if (depth === 0 && isWord(tokens[j], "FROM")) {
      add(j + 1, i);
      break;
    }
  }
}

function collectDbccTarget(
  tokens: readonly SqlToken[],
  i: number,
  add: AddTarget,
  push: PushTarget,
): void {
  const arg = isWord(tokens[i + 3], "N") && tokens[i + 4]?.kind === "string" ? i + 4 : i + 3;
  push(quotedNameParts(tokens[arg]), i);
  add(arg, i);
}

function collectOtherTarget(
  tokens: readonly SqlToken[],
  i: number,
  add: AddTarget,
  push: PushTarget,
): void {
  const t = tokens[i];
  if (isWord(t, "SYNONYM") && isWord(tokens[i - 1], "CREATE")) {
    const { next } = readNameAt(tokens, i + 1);
    if (isWord(tokens[next], "FOR")) {
      add(next + 1, i);
    }
  } else if (isWord(t, "NEXT") && isWord(tokens[i + 1], "VALUE") && isWord(tokens[i + 2], "FOR")) {
    add(i + 3, i);
  } else if (isWord(t, "RECEIVE")) {
    collectReceiveTarget(tokens, i, add);
  } else if (
    isWord(t, "DBCC") &&
    isWord(tokens[i + 1], "CHECKIDENT") &&
    isPunct(tokens[i + 2], "(")
  ) {
    collectDbccTarget(tokens, i, add, push);
  }
}

function collectTargetAt(
  tokens: readonly SqlToken[],
  i: number,
  add: AddTarget,
  push: PushTarget,
): void {
  const t = tokens[i];
  if (isWord(t, "INTO")) {
    add(i + 1, i);
  } else if (isDdlTarget(tokens, i)) {
    for (const start of readNameList(tokens, skipIfExists(tokens, i + 1)).starts) {
      add(start, i);
    }
  } else if (isWord(t, "INDEX", "STATISTICS", "TRIGGER")) {
    collectIndexTargets(tokens, i, add);
  } else if (isWord(t, ...DML_WORDS) && !isWord(tokens[i - 1], "THEN")) {
    let j = skipTop(tokens, i + 1);
    if (isWord(tokens[j], "FROM", "INTO", "STATISTICS")) {
      j += 1;
    }
    add(j, i, isWord(t, "UPDATE", "DELETE"));
  } else {
    collectOtherTarget(tokens, i, add, push);
  }
}

export function writeTargets(tokens: readonly SqlToken[]): WriteTarget[] {
  const targets: WriteTarget[] = [];
  const push: PushTarget = (parts, at, binds = false) => {
    if (parts.length > 0) {
      targets.push({ parts, at, binds });
    }
  };
  const add: AddTarget = (start, at, binds = false) => {
    const token = tokens[start];
    if (!(token?.kind === "word" && RESERVED_KEYWORDS.has(token.value))) {
      push(readName(tokens, start), at, binds);
    }
  };
  for (let i = 0; i < tokens.length; i += 1) {
    collectTargetAt(tokens, i, add, push);
  }
  return targets;
}
