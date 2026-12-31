import type { SqlToken } from "../../kernel/policy/statement.ts";
import {
  isPunct,
  isVariable,
  isWord,
  type SkipResult,
  skipExpression,
  skipGroup,
} from "../../kernel/policy/tokens.ts";

export const TRANSACTION_END: readonly string[] = ["COMMIT", "ROLLBACK"];
export const TRAN: readonly string[] = ["TRAN", "TRANSACTION"];
const AFTER_END: readonly string[] = ["RAISERROR", "THROW", "PRINT", ...TRANSACTION_END];

export const NAMED_WORDS: readonly string[] = [
  ...AFTER_END,
  "END",
  "BEGIN",
  "ELSE",
  "IF",
  "ADD",
  "ALTER",
  "BACKUP",
  "BREAK",
  "BULK",
  "CHECKPOINT",
  "CLOSE",
  "CONTINUE",
  "CONVERSATION",
  "CREATE",
  "DBCC",
  "DEALLOCATE",
  "DECLARE",
  "DELETE",
  "DENY",
  "DIALOG",
  "DISABLE",
  "DROP",
  "ENABLE",
  "EXEC",
  "EXECUTE",
  "FETCH",
  "FROM",
  "GET",
  "GOTO",
  "GRANT",
  "INSERT",
  "INTO",
  "KILL",
  "MERGE",
  "MOVE",
  "NEXT",
  "OPEN",
  "RECEIVE",
  "RECONFIGURE",
  "RESTORE",
  "RETURN",
  "REVERT",
  "REVOKE",
  "SAVE",
  "SELECT",
  "SEND",
  "SET",
  "SETUSER",
  "SHUTDOWN",
  "TRAN",
  "TRANSACTION",
  "TRUNCATE",
  "UPDATE",
  "UPDATETEXT",
  "USE",
  "WAITFOR",
  "WHILE",
  "WITH",
  "WRITETEXT",
];

const RAISERROR_OPTIONS: readonly string[] = ["LOG", "NOWAIT", "SETERROR"];

export const tokenName = (t: SqlToken): string =>
  t.kind === "word" && NAMED_WORDS.includes(t.value)
    ? t.value
    : t.kind === "word" || t.kind === "ident"
      ? "name"
      : t.kind;

function stepTransactionEnd(tokens: readonly SqlToken[], i: number): SkipResult {
  const t = tokens[i];
  let j = i + 1;
  if (isWord(tokens[j], "WORK")) {
    j += 1;
  } else if (isWord(tokens[j], ...TRAN)) {
    j += 1;
    const name = tokens[j];
    const isTranName =
      name?.kind === "ident" || (name?.kind === "word" && !NAMED_WORDS.includes(name.value));
    if (isTranName) {
      j += 1;
    }
  }
  return t?.value === "COMMIT" && isWord(tokens[j], "WITH") && isPunct(tokens[j + 1], "(")
    ? skipGroup(tokens, j + 1)
    : { next: j };
}

function stepRaiserror(tokens: readonly SqlToken[], i: number): SkipResult {
  const t = tokens[i];
  const group = isPunct(tokens[i + 1], "(") ? skipGroup(tokens, i + 1) : { bad: t };
  if (!("next" in group) || !isWord(tokens[group.next], "WITH")) {
    return group;
  }
  let j = group.next + 1;
  while (isWord(tokens[j], ...RAISERROR_OPTIONS) && isPunct(tokens[j + 1], ",")) {
    j += 2;
  }
  return isWord(tokens[j], ...RAISERROR_OPTIONS) ? { next: j + 1 } : { bad: tokens[j] ?? t };
}

function throwArgumentEnd(tokens: readonly SqlToken[], j: number): number {
  const token = tokens[j];
  if (isWord(token, "N") && tokens[j + 1]?.kind === "string") {
    return j + 2;
  }
  if (
    token !== undefined &&
    (token.kind === "number" || token.kind === "string" || isVariable(token))
  ) {
    return j + 1;
  }
  return -1;
}

function stepThrow(tokens: readonly SqlToken[], i: number): SkipResult {
  const t = tokens[i];
  const first = throwArgumentEnd(tokens, i + 1);
  if (first === -1) {
    return { next: i + 1 };
  }
  const second = isPunct(tokens[first], ",") ? throwArgumentEnd(tokens, first + 1) : -1;
  const third =
    second !== -1 && isPunct(tokens[second], ",") ? throwArgumentEnd(tokens, second + 1) : -1;
  return third === -1 ? { bad: t } : { next: third };
}

function stepAfterEnd(tokens: readonly SqlToken[], i: number): SkipResult {
  const t = tokens[i];
  if (isPunct(t, ";") || isWord(t, "ELSE")) {
    return { next: i + 1 };
  }
  if (isWord(t, ...TRANSACTION_END)) {
    return stepTransactionEnd(tokens, i);
  }
  if (isWord(t, "RAISERROR")) {
    return stepRaiserror(tokens, i);
  }
  if (isWord(t, "THROW")) {
    return stepThrow(tokens, i);
  }
  if (isWord(t, "PRINT", "IF")) {
    return skipExpression(tokens, i + 1);
  }
  if (isWord(t, "BEGIN", "END")) {
    return { next: isWord(tokens[i + 1], "TRY", "CATCH") ? i + 2 : i + 1 };
  }
  return { bad: t };
}

export function afterEndRefusal(tokens: readonly SqlToken[], start: number): SqlToken | undefined {
  let i = start;
  while (i < tokens.length) {
    const step = stepAfterEnd(tokens, i);
    if ("bad" in step) {
      return step.bad;
    }
    i = step.next;
  }
  return undefined;
}
