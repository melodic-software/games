import type { SqlToken } from "../../kernel/policy/statement.ts";
import { isPunct, isVariable, isWord, readName, skipGroup } from "../../kernel/policy/tokens.ts";
import { NAMED_WORDS, TRAN, TRANSACTION_END } from "./statement-after-end.ts";

const MODULE_KINDS: readonly string[] = ["PROC", "PROCEDURE", "FUNCTION", "TRIGGER"];
const DBCC_ALLOWED: readonly string[] = [
  "CHECKIDENT",
  "CHECKCONSTRAINTS",
  "SHOW_STATISTICS",
  "CHECKDB",
  "CHECKTABLE",
  "CHECKALLOC",
  "CHECKCATALOG",
  "USEROPTIONS",
  "OPENTRAN",
  "INPUTBUFFER",
  "SQLPERF",
];

const isStateOption = (t: SqlToken | undefined): boolean =>
  t?.kind === "word" && (t.value === "CLEAR" || t.value.startsWith("REPAIR_"));

function isSystemProcedure(parts: readonly string[]): boolean {
  const last = parts.at(-1) ?? "";
  return last.startsWith("SP_") || last.startsWith("XP_") || parts.at(-2) === "SYS";
}

const firstStatement = (tokens: readonly SqlToken[]): number => {
  let i = 0;
  while (isPunct(tokens[i], ";")) {
    i += 1;
  }
  return i;
};

export const execTarget = (tokens: readonly SqlToken[], i: number): number =>
  isVariable(tokens[i + 1]) && isPunct(tokens[i + 2], "=") ? i + 3 : i + 1;

export function callNames(tokens: readonly SqlToken[]): string[][] {
  const calls: string[][] = [];
  if (!isWord(tokens[firstStatement(tokens)], ...NAMED_WORDS)) {
    calls.push(readName(tokens, firstStatement(tokens)));
  }
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isWord(tokens[i], "EXEC", "EXECUTE") || isWord(tokens[i + 1], "AS")) {
      continue;
    }
    calls.push(readName(tokens, execTarget(tokens, i)));
  }
  return calls.filter((parts) => parts.length > 0 && parts.at(-1) !== "");
}

export function transactionControlAt(tokens: readonly SqlToken[], i: number): string | undefined {
  const token = tokens[i];
  if (token === undefined) {
    return undefined;
  }
  if (isWord(token, ...TRANSACTION_END)) {
    return token.value;
  }
  const next = tokens[i + 1];
  if (isWord(token, "BEGIN") && isWord(next, ...TRAN, "DISTRIBUTED") && next !== undefined) {
    return `BEGIN ${next.value}`;
  }
  if (isWord(token, "SAVE") && isWord(next, ...TRAN) && next !== undefined) {
    return `SAVE ${next.value}`;
  }
  return undefined;
}

function createdKindAt(tokens: readonly SqlToken[]): number {
  const i = firstStatement(tokens);
  if (
    isWord(tokens[i], "CREATE") &&
    isWord(tokens[i + 1], "OR") &&
    isWord(tokens[i + 2], "ALTER")
  ) {
    return i + 3;
  }
  return isWord(tokens[i], "CREATE", "ALTER") ? i + 1 : tokens.length;
}

export function bodyStart(tokens: readonly SqlToken[]): number {
  const i = createdKindAt(tokens);
  if (!isWord(tokens[i], ...MODULE_KINDS)) {
    return tokens.length;
  }
  const as = tokens.findIndex((t, j) => j > i && isWord(t, "AS"));
  return as === -1 ? tokens.length : as + 1;
}

function isSystemSynonymAt(tokens: readonly SqlToken[], i: number): boolean {
  if (!isWord(tokens[i], "CREATE") || !isWord(tokens[i + 1], "SYNONYM")) {
    return false;
  }
  let target = i + 2;
  while (target < tokens.length && !isWord(tokens[target], "FOR")) {
    target += 1;
  }
  return target === tokens.length || isSystemProcedure(readName(tokens, target + 1));
}

function isSystemExecAt(tokens: readonly SqlToken[], i: number): boolean {
  if (!isWord(tokens[i], "EXEC", "EXECUTE")) {
    return false;
  }
  const target = execTarget(tokens, i);
  return isVariable(tokens[target]) || isSystemProcedure(readName(tokens, target));
}

export function matchSystemProcedure(tokens: readonly SqlToken[]): boolean | undefined {
  if (isSystemProcedure(readName(tokens, firstStatement(tokens)))) {
    return true;
  }
  for (let i = 0; i < tokens.length; i += 1) {
    if (isSystemSynonymAt(tokens, i) || isSystemExecAt(tokens, i)) {
      return true;
    }
  }
  return undefined;
}

function findDbccWithOption(
  tokens: readonly SqlToken[],
  start: number,
  command: string,
): string | undefined {
  if (!isWord(tokens[start], "WITH")) {
    return undefined;
  }
  for (let j = start + 1; tokens[j]?.kind === "word" || isPunct(tokens[j], ","); j += 1) {
    const token = tokens[j];
    if (isStateOption(token) && token !== undefined) {
      return `${command} ${token.value}`;
    }
  }
  return undefined;
}

function matchDbccAt(tokens: readonly SqlToken[], i: number): string | boolean | undefined {
  const commandToken = tokens[i + 1];
  if (!isWord(commandToken, ...DBCC_ALLOWED) || commandToken === undefined) {
    return true;
  }
  const command = commandToken.value;
  if (command === "CHECKIDENT" && isPunct(tokens[i + 2], "(") && isVariable(tokens[i + 3])) {
    return "CHECKIDENT of a variable";
  }
  let j = i + 2;
  if (isPunct(tokens[j], "(")) {
    const group = skipGroup(tokens, j);
    if ("bad" in group) {
      return true;
    }
    const option = tokens.slice(j, group.next).find(isStateOption);
    if (option !== undefined) {
      return `${command} ${option.value}`;
    }
    j = group.next;
  }
  return findDbccWithOption(tokens, j, command);
}

export function matchDbcc(tokens: readonly SqlToken[]): string | boolean | undefined {
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isWord(tokens[i], "DBCC")) {
      continue;
    }
    const found = matchDbccAt(tokens, i);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}
