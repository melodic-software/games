import { REMOTE_REFUSALS, type SqlToken } from "../../kernel/policy/statement.ts";
import { isPunct, isWord } from "../../kernel/policy/tokens.ts";

export const SELECT_REFUSALS: ReadonlyMap<string, string> = new Map([
  ["INTO", "SELECT ... INTO writes a table"],
  ["OPTION", "a user OPTION (...) clause can override the per-call settings"],
  ...REMOTE_REFUSALS,
]);

export const LOCK_HINTS: readonly string[] = Object.freeze([
  "HOLDLOCK",
  "SERIALIZABLE",
  "REPEATABLEREAD",
  "UPDLOCK",
  "XLOCK",
  "PAGLOCK",
  "TABLOCK",
  "TABLOCKX",
]);

const READABLE_GLOBALS = new Set(["@@SERVERNAME", "@@VERSION", "@@SPID"]);
const SYSTEM_INFORMATION_CALLS = new Set(["HOST_NAME", "USER_NAME"]);
const CHARACTER_CONVERSION_CALLS = new Set(["CHAR", "NCHAR", "ASCII"]);
const CONVERT_CALLS = new Set(["CONVERT", "TRY_CONVERT"]);

const OUTSIDE_PREFIXES = Object.freeze([
  "DM_CRYPTOGRAPHIC_PROVIDER",
  "DM_EXEC_DESCRIBE_FIRST_RESULT_SET",
  "DM_OS_ENUMERATE_",
  "DM_OS_FILE_",
  "FN_DUMP_DBLOG",
  "FN_GET_AUDIT_FILE",
  "FN_TRACE_",
  "FN_XE_",
  "SP_DESCRIBE_",
  "SP_EXECUTESQL",
  "SP_OA",
]);
const OUTSIDE_NAMES = new Set(["DM_OS_LIST_FILES", "FN_DBLOG"]);
const REMOTE_NAMES = new Map(REMOTE_REFUSALS);

const isNamePart = (t: SqlToken | undefined): t is SqlToken =>
  t?.kind === "word" || t?.kind === "ident";

const nameOf = (t: SqlToken): string =>
  t.kind === "ident" ? t.value.trimEnd().toUpperCase() : t.value;

function isTypePosition(tokens: readonly SqlToken[], k: number): boolean {
  if (isWord(tokens[k - 1], "AS")) {
    return true;
  }
  const prev2 = tokens[k - 2];
  return isPunct(tokens[k - 1], "(") && prev2?.kind === "word" && CONVERT_CALLS.has(prev2.value);
}

function functionRefusal(tokens: readonly SqlToken[], k: number): string | undefined {
  const token = tokens[k];
  if (token === undefined) {
    return undefined;
  }
  const value = nameOf(token);
  if (token.kind === "word" && value.startsWith("@@") && !READABLE_GLOBALS.has(value)) {
    return `the ${value} global is not allowed: only @@SERVERNAME, @@VERSION and @@SPID may be read`;
  }
  if (!isPunct(tokens[k + 1], "(")) {
    return undefined;
  }
  if (SYSTEM_INFORMATION_CALLS.has(value)) {
    return `the ${value}() system-information call is not allowed`;
  }
  if (CHARACTER_CONVERSION_CALLS.has(value) && !isTypePosition(tokens, k)) {
    return `the ${value}(...) character-conversion call is not allowed`;
  }
  return undefined;
}

function identRefusal(name: string): string | undefined {
  if (REMOTE_NAMES.has(name)) {
    return REMOTE_NAMES.get(name);
  }
  return LOCK_HINTS.includes(name) ? `the ${name} lock hint is not allowed` : undefined;
}

export function nameRefusal(tokens: readonly SqlToken[], k: number): string | undefined {
  const t = tokens[k];
  if (t === undefined) {
    return undefined;
  }
  if (t.kind === "string") {
    return t.value.startsWith("\\\\") ? "a string holding a UNC path is not allowed" : undefined;
  }
  if (t.kind !== "word" && t.kind !== "ident") {
    return undefined;
  }
  const name = nameOf(t);
  if (OUTSIDE_NAMES.has(name) || OUTSIDE_PREFIXES.some((prefix) => name.startsWith(prefix))) {
    return `${name} compiles text or reaches outside the server (a file, a share or another host), which a read may not do`;
  }
  if (name.startsWith("XP_")) {
    return `${name} is an extended stored procedure name, which a read may not reach`;
  }
  if (t.kind === "ident") {
    const refusal = identRefusal(name);
    if (refusal !== undefined) {
      return refusal;
    }
  }
  const following = tokens[k + 1];
  if (name === "NEXT" && isNamePart(following) && nameOf(following) === "VALUE") {
    return "NEXT VALUE FOR advances a sequence, which a rollback does not undo";
  }
  return functionRefusal(tokens, k);
}

export function hasFourPartName(tokens: readonly SqlToken[]): boolean {
  let dots = 0;
  for (let k = 0; k < tokens.length; k += 1) {
    const t = tokens[k];
    if (isPunct(t, ".")) {
      dots += 1;
      if (dots >= 3 && !isPunct(tokens[k + 1], "*")) {
        return true;
      }
    } else if (!isNamePart(t) || isNamePart(tokens[k - 1])) {
      dots = 0;
    }
  }
  return false;
}

function parenDelta(t: SqlToken | undefined): number {
  if (t?.kind !== "punct") {
    return 0;
  }
  if (t.value === ")") {
    return 1;
  }
  return t.value === "(" ? -1 : 0;
}

function hasPrecedingOffset(tokens: readonly SqlToken[], start: number): boolean {
  let depth = 0;
  for (let j = start; j >= 0; j -= 1) {
    const t = tokens[j];
    depth += parenDelta(t);
    if (depth !== 0 || t?.kind !== "word") {
      continue;
    }
    if (t.value === "OFFSET") {
      return true;
    }
    if (!t.value.startsWith("@")) {
      return false;
    }
  }
  return false;
}

export function isOffsetFetch(tokens: readonly SqlToken[], k: number): boolean {
  if (!isWord(tokens[k - 1], "ROW") && !isWord(tokens[k - 1], "ROWS")) {
    return false;
  }
  if (!isWord(tokens[k + 1], "NEXT") && !isWord(tokens[k + 1], "FIRST")) {
    return false;
  }
  return hasPrecedingOffset(tokens, k - 2);
}

export const isTemporalTo = (tokens: readonly SqlToken[], k: number): boolean =>
  isWord(tokens[k], "TO") && isWord(tokens[k - 2], "FROM") && isWord(tokens[k - 3], "SYSTEM_TIME");
