import {
  isSemicolon,
  isSetOperator,
  refuse,
  refuseUnlessSingle,
  type SqlToken,
  STATEMENT_WORDS,
  type StatementRefusal,
  tokenizeOrRefuse,
} from "../../kernel/policy/statement.ts";
import { isWord } from "../../kernel/policy/tokens.ts";
import { type ContinuationCheck, createContinuationCheck } from "./statement-continuation.ts";
import { namedWordRefusal } from "./statement-continuation-words.ts";
import {
  hasFourPartName,
  isOffsetFetch,
  isTemporalTo,
  LOCK_HINTS,
  nameRefusal,
  SELECT_REFUSALS,
} from "./statement-keywords.ts";

export { LOCK_HINTS };

export type ReadStatementCheck = { readonly ok: true } | StatementRefusal;

interface ReadScanState {
  depth: number;
  mainSeen: boolean;
}

const isSetOperatorSelect = (tokens: readonly SqlToken[], k: number): boolean => {
  const prev = tokens[k - 1];
  return isSetOperator(prev) && (!isWord(prev, "ALL") || isWord(tokens[k - 2], "UNION"));
};

function stepPunctToken(
  state: ReadScanState,
  tokens: readonly SqlToken[],
  k: number,
  continuation: ContinuationCheck,
): string | undefined {
  const t = tokens[k];
  if (t?.value === "(") {
    state.depth += 1;
  }
  if (t?.value === ")") {
    state.depth -= 1;
  }
  if (state.depth < 0) {
    return "unbalanced parentheses";
  }
  const check = state.depth === 0 || (state.depth === 1 && t?.value === "(");
  return check ? continuation(tokens, k) : undefined;
}

function checkReadWord(
  tokens: readonly SqlToken[],
  k: number,
  depth: number,
  continuation: ContinuationCheck,
): string | undefined {
  const t = tokens[k];
  if (t === undefined) {
    return undefined;
  }
  if (STATEMENT_WORDS.has(t.value)) {
    return `${t.value} is not allowed: only one read statement may run`;
  }
  if (t.value === "FETCH" && !isOffsetFetch(tokens, k)) {
    return "FETCH outside OFFSET ... ROWS FETCH NEXT|FIRST is not allowed";
  }
  if (SELECT_REFUSALS.has(t.value)) {
    return SELECT_REFUSALS.get(t.value);
  }
  if (LOCK_HINTS.includes(t.value)) {
    return `the ${t.value} lock hint is not allowed`;
  }
  if (depth !== 0) {
    return undefined;
  }
  const named = isTemporalTo(tokens, k) ? undefined : namedWordRefusal(t.value);
  return named ?? continuation(tokens, k);
}

function stepReadToken(
  state: ReadScanState,
  tokens: readonly SqlToken[],
  k: number,
  continuation: ContinuationCheck,
): string | undefined {
  const t = tokens[k];
  if (t === undefined) {
    return undefined;
  }
  if (t.kind === "punct") {
    return stepPunctToken(state, tokens, k, continuation);
  }
  const named = nameRefusal(tokens, k);
  if (named) {
    return named;
  }
  if (t.kind !== "word") {
    return state.depth === 0 ? continuation(tokens, k) : undefined;
  }
  const wordRefusal = checkReadWord(tokens, k, state.depth, continuation);
  if (wordRefusal) {
    return wordRefusal;
  }
  if (t.value === "SELECT" && state.depth === 0 && k > 0 && !isSetOperatorSelect(tokens, k)) {
    if (state.mainSeen) {
      return "only one statement is allowed; a second SELECT follows the first";
    }
    state.mainSeen = true;
  }
  return undefined;
}

export function checkStatement(sql: unknown): ReadStatementCheck {
  const tokenized = tokenizeOrRefuse(sql, { strict: true });
  if ("refusal" in tokenized) {
    return tokenized.refusal;
  }
  const { tokens } = tokenized;
  while (isSemicolon(tokens.at(-1))) {
    tokens.pop();
  }
  const notSingle = refuseUnlessSingle(tokens);
  if (notSingle) {
    return notSingle;
  }
  const first = tokens[0];
  if (
    first === undefined ||
    first.kind !== "word" ||
    (first.value !== "SELECT" && first.value !== "WITH")
  ) {
    return refuse("only a SELECT, optionally led by WITH, is allowed");
  }
  const state: ReadScanState = { depth: 0, mainSeen: first.value === "SELECT" };
  const continuation = createContinuationCheck();
  for (let k = 0; k < tokens.length; k += 1) {
    const reason = stepReadToken(state, tokens, k, continuation);
    if (reason) {
      return refuse(reason);
    }
  }
  if (state.depth !== 0) {
    return refuse("unbalanced parentheses");
  }
  if (!state.mainSeen) {
    return refuse("a WITH must lead a SELECT");
  }
  if (hasFourPartName(tokens)) {
    return refuse("a four-part name (linked server) reaches outside the registered server");
  }
  return { ok: true };
}
