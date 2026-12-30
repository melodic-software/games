import { collectWriteTargets } from "./cross-database-targets.ts";
import {
  groupEnd,
  isName,
  isPunct,
  isWord,
  namePart,
  readNameAt,
  type SqlToken,
  skipTableHint,
} from "./sql-lexer.ts";

const RESERVED_KEYWORDS = new Set(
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

const DOUBTFUL_ALIASES = new Set(
  "THROW SEND RECEIVE GET MOVE ENABLE DISABLE OUTPUT WINDOW".split(" "),
);

interface ScopeStandIn {
  readonly aliases: Set<string>;
  readonly exposed: Set<string>;
}

const isRemoteName = (parts: readonly string[], remoteCtes: ReadonlySet<string>): boolean =>
  parts.length >= 3 || (parts.length === 1 && remoteCtes.has(parts[0] ?? ""));

interface CteSpan {
  readonly name: string;
  readonly from: number;
  readonly to: number;
}

function findCteSpans(tokens: readonly SqlToken[]): CteSpan[] {
  const ctes: CteSpan[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (
      tok === undefined ||
      isPunct(tokens[i - 1], ".") ||
      isPunct(tokens[i + 1], ".") ||
      !isName(tok)
    ) {
      continue;
    }
    const j = isPunct(tokens[i + 1], "(") ? groupEnd(tokens, i + 1) : i + 1;
    if (isWord(tokens[j], "AS") && isPunct(tokens[j + 1], "(")) {
      ctes.push({ name: namePart(tok.value), from: j + 2, to: groupEnd(tokens, j + 1) - 1 });
    }
  }
  return ctes;
}

function cteReferencesRemote(
  tokens: readonly SqlToken[],
  cte: CteSpan,
  remote: ReadonlySet<string>,
): boolean {
  for (let i = cte.from; i < cte.to; i += 1) {
    if (!isPunct(tokens[i - 1], ".") && isRemoteName(readNameAt(tokens, i).parts, remote)) {
      return true;
    }
  }
  return false;
}

function collectRemoteCtes(tokens: readonly SqlToken[]): Set<string> {
  const ctes = findCteSpans(tokens);
  const remote = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const cte of ctes) {
      if (!remote.has(cte.name) && cteReferencesRemote(tokens, cte, remote)) {
        remote.add(cte.name);
        grew = true;
      }
    }
  }
  return remote;
}

function recordFromStandIn(
  tokens: readonly SqlToken[],
  parts: readonly string[],
  next: number,
  found: ScopeStandIn,
): void {
  const cursor = skipTableHint(tokens, next);
  const hasAs = isWord(tokens[cursor], "AS");
  const alias = tokens[hasAs ? cursor + 1 : cursor];
  const aliased =
    alias !== undefined &&
    isName(alias) &&
    (hasAs || alias.kind === "ident" || !RESERVED_KEYWORDS.has(alias.value));
  if (aliased) {
    found.aliases.add(namePart(alias.value));
  }
  const doubtful = aliased && !hasAs && alias.kind === "word" && DOUBTFUL_ALIASES.has(alias.value);
  if (parts.length >= 3 && (!aliased || doubtful)) {
    found.exposed.add(parts.at(-1) ?? "");
    found.exposed.add(parts.slice(-2).join("."));
  }
}

function collectFromStandIns(
  tokens: readonly SqlToken[],
  remoteCtes: ReadonlySet<string>,
): ScopeStandIn {
  const found: ScopeStandIn = { aliases: new Set(), exposed: new Set() };
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isWord(tokens[i], "FROM", "JOIN")) {
      continue;
    }
    const { parts, next } = readNameAt(tokens, i + 1);
    if (isRemoteName(parts, remoteCtes)) {
      recordFromStandIn(tokens, parts, next, found);
    }
  }
  return found;
}

function isBoundRemote(parts: readonly string[], standIns: ScopeStandIn): boolean {
  const joined = parts.join(".");
  return (
    (parts.length === 1 && standIns.aliases.has(joined)) ||
    standIns.exposed.has(joined) ||
    (parts.length === 2 && standIns.exposed.has(`.${parts[1] ?? ""}`))
  );
}

function createsRemoteView(tokens: readonly SqlToken[]): boolean {
  const hasInlineTable = tokens.some(
    (tok, j) => isWord(tok, "RETURNS") && isWord(tokens[j + 1], "TABLE"),
  );
  return tokens.some((tok, i) => {
    const isViewOrTvf =
      (isWord(tok, "VIEW") || (hasInlineTable && isWord(tok, "FUNCTION"))) &&
      isWord(tokens[i - 1], "CREATE", "ALTER") &&
      !isWord(tokens[i - 2], "GRANT", "DENY", "REVOKE") &&
      !isPunct(tokens[i - 2], ",");
    if (!isViewOrTvf) {
      return false;
    }
    for (let j = i + 1; j < tokens.length; j += 1) {
      if (isWord(tokens[j], "FROM", "JOIN") && readNameAt(tokens, j + 1).parts.length >= 3) {
        return true;
      }
    }
    return false;
  });
}

export function writesAcrossDatabases(tokens: readonly SqlToken[]): boolean {
  if (createsRemoteView(tokens)) {
    return true;
  }
  const remoteCtes = collectRemoteCtes(tokens);
  const standIns = collectFromStandIns(tokens, remoteCtes);
  return collectWriteTargets(tokens).some(
    ({ parts, binds }) =>
      isRemoteName(parts, remoteCtes) || (binds && isBoundRemote(parts, standIns)),
  );
}
