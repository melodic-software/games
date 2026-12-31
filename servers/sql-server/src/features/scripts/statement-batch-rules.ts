import { writesAcrossDatabases } from "../../kernel/policy/cross-database.ts";
import { REMOTE_REFUSALS, type SqlToken } from "../../kernel/policy/statement.ts";
import { isName, isPunct, isWord, readName } from "../../kernel/policy/tokens.ts";
import { afterEndRefusal, TRAN, TRANSACTION_END, tokenName } from "./statement-after-end.ts";
import {
  bodyStart,
  callNames,
  execTarget,
  matchDbcc,
  matchSystemProcedure,
  transactionControlAt,
} from "./statement-calls.ts";
import type { ScriptRuleId } from "./statement-rules-catalog.ts";

export { callNames, execTarget, transactionControlAt };

interface CommitBeginCounter {
  begins: number;
  commits: number;
}

export type BatchRuleMatcher = (
  tokens: readonly SqlToken[],
  count: CommitBeginCounter,
) => string | boolean | undefined;

const REMOTE_WORDS: readonly string[] = REMOTE_REFUSALS.map(([word]) => word);
const NOT_IN_TRANSACTION: readonly string[] = ["BACKUP", "RESTORE", "RECONFIGURE"];
const IMPLICIT_ON: readonly string[] = ["IMPLICIT_TRANSACTIONS", "ANSI_DEFAULTS"];

function matchNotInTransaction(tokens: readonly SqlToken[]): string | undefined {
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token !== undefined && isWord(token, ...NOT_IN_TRANSACTION)) {
      return token.value;
    }
    if (
      token !== undefined &&
      isWord(token, "ALTER", "CREATE", "DROP") &&
      isWord(tokens[i + 1], "DATABASE")
    ) {
      return `${token.value} DATABASE`;
    }
  }
  return undefined;
}

function matchCommitWithoutBegin(
  tokens: readonly SqlToken[],
  count: CommitBeginCounter,
): boolean | undefined {
  const end = bodyStart(tokens);
  for (let i = 0; i < end; i += 1) {
    if (isWord(tokens[i], "BEGIN") && isWord(tokens[i + 1], ...TRAN)) {
      count.begins += 1;
    }
    if (isWord(tokens[i], "COMMIT")) {
      count.commits += 1;
      if (count.commits > count.begins) {
        return true;
      }
    }
  }
  return undefined;
}

function matchImplicitTransactions(tokens: readonly SqlToken[]): string | undefined {
  const end = bodyStart(tokens);
  for (let i = 0; i < end; i += 1) {
    if (!isWord(tokens[i], "SET")) {
      continue;
    }
    const options: string[] = [];
    let j = i + 1;
    while (tokens[j]?.kind === "word") {
      const optionToken = tokens[j];
      if (optionToken !== undefined) {
        options.push(optionToken.value);
      }
      j += 1;
      if (!isPunct(tokens[j], ",")) {
        break;
      }
      j += 1;
    }
    const option = options.find((name) => IMPLICIT_ON.includes(name));
    if (option !== undefined && isWord(tokens[j], "ON")) {
      return `SET ${option} ON`;
    }
  }
  return undefined;
}

function matchImpersonation(tokens: readonly SqlToken[]): string | undefined {
  if (tokens.some((t) => isWord(t, "SETUSER"))) {
    return "SETUSER";
  }
  const end = bodyStart(tokens);
  for (let i = 0; i < end; i += 1) {
    const kind = tokens[i + 2];
    if (
      isWord(tokens[i], "EXEC", "EXECUTE") &&
      isWord(tokens[i + 1], "AS") &&
      isWord(kind, "LOGIN", "USER") &&
      kind !== undefined
    ) {
      return `EXECUTE AS ${kind.value}`;
    }
  }
  return undefined;
}

function matchServerOperation(tokens: readonly SqlToken[]): string | undefined {
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    const next = tokens[i + 1];
    const third = tokens[i + 2];
    if (t !== undefined && isWord(t, "SHUTDOWN", "KILL")) {
      return t.value;
    }
    if (isWord(t, "BULK") && isWord(next, "INSERT")) {
      return "BULK INSERT";
    }
    if (
      t !== undefined &&
      third !== undefined &&
      isWord(t, "CREATE", "ALTER") &&
      isWord(next, "EXTERNAL") &&
      isWord(third, "DATA", "TABLE", "FILE")
    ) {
      return `${t.value} EXTERNAL ${third.value}`;
    }
  }
  return undefined;
}

export const BATCH_RULES: readonly (readonly [ScriptRuleId, BatchRuleMatcher])[] = [
  [
    "four-part-name",
    (tokens) =>
      tokens.some((_t, i) => !isPunct(tokens[i - 1], ".") && readName(tokens, i).length >= 4),
  ],
  ["remote-rowset", (tokens) => tokens.find((t) => isWord(t, ...REMOTE_WORDS))?.value],
  [
    "external-rest",
    (tokens) =>
      tokens.some((t) => isName(t) && t.value.toUpperCase() === "SP_INVOKE_EXTERNAL_REST_ENDPOINT"),
  ],
  ["system-procedure", matchSystemProcedure],
  ["cross-database-call", (tokens) => callNames(tokens).some((parts) => parts.length >= 3)],
  ["cross-database-write", (tokens) => writesAcrossDatabases(tokens)],
  ["not-in-transaction", matchNotInTransaction],
  ["use-database", (tokens) => tokens.some((t) => isWord(t, "USE"))],
  [
    "dynamic-sql",
    (tokens) => tokens.some((t, i) => isWord(t, "EXEC", "EXECUTE") && isPunct(tokens[i + 1], "(")),
  ],
  ["while-goto", (tokens) => tokens.find((t) => isWord(t, "WHILE", "GOTO"))?.value],
  [
    "distributed-transaction",
    (tokens) => tokens.some((t, i) => isWord(t, "BEGIN") && isWord(tokens[i + 1], "DISTRIBUTED")),
  ],
  ["commit-without-begin", matchCommitWithoutBegin],
  [
    "statement-after-transaction-end",
    (tokens) => {
      const end = bodyStart(tokens);
      const from = tokens.findIndex((t, i) => i < end && isWord(t, ...TRANSACTION_END));
      if (from === -1) {
        return undefined;
      }
      const bad = afterEndRefusal(tokens, from);
      return bad === undefined ? undefined : `${tokenName(bad)} after ${tokens[from]?.value ?? ""}`;
    },
  ],
  [
    "module-transaction-control",
    (tokens) => {
      const start = bodyStart(tokens);
      return tokens.some((_t, i) => i >= start && transactionControlAt(tokens, i) !== undefined);
    },
  ],
  ["implicit-transactions", matchImplicitTransactions],
  ["impersonation", matchImpersonation],
  ["server-operation", matchServerOperation],
  ["dbcc", matchDbcc],
];
