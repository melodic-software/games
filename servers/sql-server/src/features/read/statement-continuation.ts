import type { SqlToken } from "../../kernel/policy/statement.ts";
import { isPunct, isWord } from "../../kernel/policy/tokens.ts";
import {
  ACCEPTED_OPERAND_KEYWORDS,
  CLOSING_KEYWORDS,
  FOR_OPTIONS,
  NOT_AFTER_TERM,
  READ_RESERVED_KEYWORDS,
} from "./statement-continuation-words.ts";
import { isTemporalTo } from "./statement-keywords.ts";

interface ContinuationState {
  afterTerm: boolean;
  aliased: boolean;
  callable: boolean;
  inFor: boolean;
  top: "count" | "open" | undefined;
  openJoins: number;
}

export type ContinuationCheck = (tokens: readonly SqlToken[], k: number) => string | undefined;

const secondStatement = (what: string): string =>
  `${what} starts a second statement after a complete SELECT: only one read statement may run`;

function opensQuery(tokens: readonly SqlToken[], k: number): boolean {
  let j = k + 1;
  while (isPunct(tokens[j], "(")) {
    j += 1;
  }
  return isWord(tokens[j], "SELECT") || isWord(tokens[j], "WITH");
}

function opensColumnList(tokens: readonly SqlToken[], k: number): boolean {
  for (let j = k + 1; j < tokens.length; j += 2) {
    const name = tokens[j];
    const isName =
      name?.kind === "ident" ||
      (name?.kind === "word" &&
        !ACCEPTED_OPERAND_KEYWORDS.has(name.value) &&
        !READ_RESERVED_KEYWORDS.has(name.value));
    if (!isName) {
      return false;
    }
    const next = tokens[j + 1];
    if (next?.kind !== "punct") {
      return false;
    }
    if (next.value === ")") {
      return true;
    }
    if (next.value !== ",") {
      return false;
    }
  }
  return false;
}

function setTerm(state: ContinuationState, alias: boolean, name = false): void {
  state.afterTerm = true;
  state.aliased = alias;
  state.callable = name && !alias;
}

function clearTerm(state: ContinuationState): void {
  state.afterTerm = false;
  state.callable = false;
}

function consumeTopToken(state: ContinuationState, t: SqlToken): boolean {
  if (state.top === "count") {
    if (t.kind === "number" || (t.kind === "word" && t.value.startsWith("@"))) {
      state.top = undefined;
      return true;
    }
    if (isPunct(t, "(")) {
      state.top = "open";
      return true;
    }
    state.top = undefined;
    return false;
  }
  if (state.top === "open" && isPunct(t, ")")) {
    state.top = undefined;
    clearTerm(state);
    return true;
  }
  return false;
}

function checkPunctContinuation(
  state: ContinuationState,
  tokens: readonly SqlToken[],
  k: number,
): string | undefined {
  const t = tokens[k];
  if (t?.value === "(" && state.afterTerm) {
    if (opensQuery(tokens, k)) {
      return secondStatement("a parenthesized query after a complete term");
    }
    if (!state.callable && !(state.aliased && opensColumnList(tokens, k))) {
      return secondStatement("a parenthesis after a complete term");
    }
  }
  if (t?.value === ")") {
    setTerm(state, false);
  } else {
    clearTerm(state);
  }
  return undefined;
}

function checkNonWordContinuation(
  state: ContinuationState,
  t: SqlToken,
  prev: SqlToken | undefined,
  afterAs: boolean,
): string | undefined {
  if (t.kind === "number") {
    if (state.afterTerm) {
      return secondStatement(`the value ${t.value}`);
    }
    setTerm(state, false);
    return undefined;
  }
  if (t.kind === "string" && isWord(prev, "N") && state.afterTerm && !state.aliased) {
    state.callable = false;
    return undefined;
  }
  if (state.afterTerm && state.aliased) {
    return secondStatement(`the ${t.kind === "string" ? "string" : "name"} after an alias`);
  }
  setTerm(state, state.afterTerm || afterAs, t.kind === "ident");
  return undefined;
}

function consumeSpecialWord(
  state: ContinuationState,
  tokens: readonly SqlToken[],
  k: number,
): boolean {
  const token = tokens[k];
  if (token === undefined) {
    return false;
  }
  const word = token.value;
  const prev = tokens[k - 1];
  if (word === "FOR") {
    state.inFor = true;
  }
  if (state.inFor && FOR_OPTIONS.has(word)) {
    setTerm(state, false, true);
    return true;
  }
  if (word === "ALL" && isWord(prev, "SYSTEM_TIME")) {
    setTerm(state, false);
    return true;
  }
  if (isTemporalTo(tokens, k) || (word === "SETS" && isWord(prev, "GROUPING"))) {
    clearTerm(state);
    return true;
  }
  return false;
}

function checkClauseWordContinuation(
  state: ContinuationState,
  word: string,
  afterAs: boolean,
): string | undefined {
  if (ACCEPTED_OPERAND_KEYWORDS.has(word)) {
    if (state.afterTerm && NOT_AFTER_TERM.has(word)) {
      return secondStatement(word);
    }
    if (word === "TOP") {
      state.top = "count";
    }
    clearTerm(state);
    return undefined;
  }
  if (CLOSING_KEYWORDS.has(word)) {
    setTerm(state, true);
    return undefined;
  }
  if (word === "END") {
    setTerm(state, false);
    return undefined;
  }
  if (state.afterTerm && (state.aliased || word === "USER")) {
    return secondStatement(word);
  }
  setTerm(state, state.afterTerm || afterAs, true);
  return undefined;
}

function checkWordContinuation(
  state: ContinuationState,
  tokens: readonly SqlToken[],
  k: number,
  afterAs: boolean,
): string | undefined {
  if (consumeSpecialWord(state, tokens, k)) {
    return undefined;
  }
  const word = tokens[k]?.value ?? "";
  if (word === "JOIN") {
    state.openJoins += 1;
  }
  if (word === "ON") {
    if (state.openJoins === 0) {
      return secondStatement("ON with no JOIN");
    }
    state.openJoins -= 1;
  }
  return checkClauseWordContinuation(state, word, afterAs);
}

export function createContinuationCheck(): ContinuationCheck {
  const state: ContinuationState = {
    afterTerm: false,
    aliased: false,
    callable: false,
    inFor: false,
    top: undefined,
    openJoins: 0,
  };
  return (tokens, k) => {
    const t = tokens[k];
    if (t === undefined) {
      return undefined;
    }
    const prev = tokens[k - 1];
    const afterAs = isWord(prev, "AS");
    if (state.top !== undefined && consumeTopToken(state, t)) {
      return undefined;
    }
    if (t.kind === "punct") {
      return checkPunctContinuation(state, tokens, k);
    }
    if (t.kind !== "word") {
      return checkNonWordContinuation(state, t, prev, afterAs);
    }
    return checkWordContinuation(state, tokens, k, afterAs);
  };
}
