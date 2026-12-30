import {
  isName,
  isPunct,
  isWord,
  namePart,
  readNameAt,
  type SqlToken,
  skipTableHint,
  skipTop,
} from "./sql-lexer.ts";

export interface TargetEntry {
  readonly parts: readonly string[];
  readonly at: number;
  readonly binds: boolean;
}

const DML_WORDS = ["INSERT", "UPDATE", "DELETE", "MERGE"] as const;
const DDL_KINDS = ["TABLE", "SEQUENCE", "QUEUE"] as const;
const DDL_VERBS = ["CREATE", "ALTER", "DROP", "TRUNCATE"] as const;

const quotedNameParts = (tok: SqlToken | undefined): string[] =>
  tok?.kind === "string" || tok?.kind === "ident" ? tok.value.split(".").map(namePart) : [];

const isDdlTarget = (tokens: readonly SqlToken[], i: number): boolean =>
  isWord(tokens[i], ...DDL_KINDS) &&
  (isWord(tokens[i - 1], ...DDL_VERBS) ||
    (isWord(tokens[i], "TABLE") &&
      isWord(tokens[i - 1], "EXTERNAL") &&
      isWord(tokens[i - 2], ...DDL_VERBS)));

const skipIfExists = (tokens: readonly SqlToken[], i: number): number =>
  isWord(tokens[i], "IF") && isWord(tokens[i + 1], "EXISTS") ? i + 2 : i;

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

function collectIndexTargets(
  tokens: readonly SqlToken[],
  i: number,
  add: (start: number, at: number) => void,
): void {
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

function collectReceiveTarget(
  tokens: readonly SqlToken[],
  i: number,
  add: (start: number, at: number) => void,
): void {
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
  add: (start: number, at: number) => void,
  push: (parts: readonly string[], at: number, binds?: boolean) => void,
): void {
  const arg = isWord(tokens[i + 3], "N") && tokens[i + 4]?.kind === "string" ? i + 4 : i + 3;
  push(quotedNameParts(tokens[arg]), i);
  add(arg, i);
}

function collectDmlTarget(
  tokens: readonly SqlToken[],
  i: number,
  add: (start: number, at: number, binds?: boolean) => void,
): void {
  const tok = tokens[i];
  const prev = tokens[i - 1];
  if (isWord(prev, "THEN", "FOR", "OF", "AFTER", "BEFORE", "BULK", "GRANT", "DENY", "REVOKE")) {
    return;
  }
  if (isWord(prev, "ON") && isWord(tokens[i + 1], "CASCADE", "SET", "NO")) {
    return;
  }
  let target = skipTop(tokens, i + 1);
  if (
    (isWord(tok, "INSERT", "MERGE") && isWord(tokens[target], "INTO")) ||
    (isWord(tok, "DELETE") && isWord(tokens[target], "FROM"))
  ) {
    target += 1;
  }
  if (isName(tokens[target])) {
    add(target, i, isWord(tok, "UPDATE", "DELETE"));
  }
}

function collectOtherTarget(
  tokens: readonly SqlToken[],
  i: number,
  add: (start: number, at: number, binds?: boolean) => void,
  push: (parts: readonly string[], at: number, binds?: boolean) => void,
): void {
  const tok = tokens[i];
  if (isWord(tok, "SYNONYM") && isWord(tokens[i - 1], "CREATE")) {
    const { next } = readNameAt(tokens, i + 1);
    if (isWord(tokens[next], "FOR")) {
      add(next + 1, i);
    }
  } else if (
    isWord(tok, "NEXT") &&
    isWord(tokens[i + 1], "VALUE") &&
    isWord(tokens[i + 2], "FOR")
  ) {
    add(i + 3, i);
  } else if (isWord(tok, "RECEIVE")) {
    collectReceiveTarget(tokens, i, add);
  } else if (
    isWord(tok, "DBCC") &&
    isWord(tokens[i + 1], "CHECKIDENT") &&
    isPunct(tokens[i + 2], "(")
  ) {
    collectDbccTarget(tokens, i, add, push);
  }
}

export function collectWriteTargets(tokens: readonly SqlToken[]): TargetEntry[] {
  const found: TargetEntry[] = [];
  const push = (parts: readonly string[], at: number, binds = false): void => {
    if (parts.length > 0) {
      found.push({ parts, at, binds });
    }
  };
  const add = (start: number, at: number, binds = false): void => {
    push(readNameAt(tokens, start).parts, at, binds);
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (isWord(tok, "INTO")) {
      add(i + 1, i);
    } else if (isDdlTarget(tokens, i)) {
      for (const start of readNameList(tokens, skipIfExists(tokens, i + 1)).starts) {
        add(start, i);
      }
    } else if (isWord(tok, "INDEX") && isWord(tokens[i - 1], ...DDL_VERBS)) {
      collectIndexTargets(tokens, i, add);
    } else if (isWord(tok, ...DML_WORDS)) {
      collectDmlTarget(tokens, i, add);
    } else {
      collectOtherTarget(tokens, i, add, push);
    }
  }
  return found;
}
