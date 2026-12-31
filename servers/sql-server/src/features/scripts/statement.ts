import { type SqlToken, tokenizeOrRefuse } from "../../kernel/policy/statement.ts";
import { isPunct, isVariable, isWord, readName } from "../../kernel/policy/tokens.ts";
import { compareCodeUnits } from "../../kernel/policy/values.ts";
import {
  BATCH_RULES,
  callNames,
  execTarget,
  transactionControlAt,
} from "./statement-batch-rules.ts";
import { refuseScript, SCRIPT_RULES } from "./statement-rules-catalog.ts";
import { type ScriptBatch, type SplitScriptResult, splitScript } from "./statement-split.ts";

export { SCRIPT_RULES, type ScriptBatch, type SplitScriptResult, splitScript };

export function checkScript(
  text: unknown,
  options?: { readonly maxBytes?: unknown },
): SplitScriptResult {
  const split = splitScript(text, options);
  if (!split.ok) {
    return split;
  }
  const count = { begins: 0, commits: 0 };
  for (const [index, { text: batchText, line }] of split.batches.entries()) {
    const where = { batch: index + 1, line };
    const tokenized = tokenizeOrRefuse(batchText, { strict: true });
    if ("refusal" in tokenized) {
      return {
        ...refuseScript("script-unreadable", where),
        reason: `${SCRIPT_RULES["script-unreadable"].reason}: ${tokenized.refusal.reason}`,
      };
    }
    const { tokens } = tokenized;
    for (const [rule, match] of BATCH_RULES) {
      const found = match(tokens, count);
      if (found) {
        return refuseScript(rule, {
          ...where,
          ...(typeof found === "string" ? { keyword: found } : {}),
        });
      }
    }
  }
  return split;
}

export function calledProcedures(
  batches: readonly { readonly text: string }[],
  { strict = true }: { readonly strict?: boolean } = {},
): string[] {
  const names = new Set<string>();
  for (const { text } of batches) {
    const tokenized = tokenizeOrRefuse(text, { strict });
    const tokens = "tokens" in tokenized ? tokenized.tokens : [];
    for (const parts of callNames(tokens)) {
      const last = parts.at(-1);
      if (last !== undefined) {
        names.add(last);
      }
    }
  }
  return [...names].sort(compareCodeUnits);
}

export function createdProcedures(batches: readonly { readonly text: string }[]): string[] {
  const names = new Set<string>();
  for (const { text } of batches) {
    const tokenized = tokenizeOrRefuse(text, { strict: true });
    const tokens = "tokens" in tokenized ? tokenized.tokens : [];
    for (let i = 0; i < tokens.length; i += 1) {
      if (isWord(tokens[i], "CREATE", "ALTER") && isWord(tokens[i + 1], "PROC", "PROCEDURE")) {
        const last = readName(tokens, i + 2).at(-1);
        if (last !== undefined) {
          names.add(last);
        }
      }
    }
  }
  return [...names].sort(compareCodeUnits);
}

export function commitCount(batches: readonly { readonly text: string }[]): number {
  let commits = 0;
  for (const { text } of batches) {
    const tokenized = tokenizeOrRefuse(text, { strict: true });
    const tokens = "tokens" in tokenized ? tokenized.tokens : [];
    commits += tokens.filter((t) => isWord(t, "COMMIT")).length;
  }
  return commits;
}

function matchModuleControlAt(tokens: readonly SqlToken[], i: number): string | undefined {
  const control = transactionControlAt(tokens, i);
  if (control !== undefined) {
    return control;
  }
  if (isWord(tokens[i], "EXEC", "EXECUTE")) {
    const target = execTarget(tokens, i);
    if (isPunct(tokens[target], "(") || isVariable(tokens[target])) {
      return "dynamic SQL";
    }
  }
  return undefined;
}

export function moduleTransactionControl(definition: unknown): string | undefined {
  if (typeof definition !== "string" || definition.trim() === "") {
    return "a definition this login cannot read";
  }
  const tokenized = tokenizeOrRefuse(definition);
  if ("refusal" in tokenized) {
    return "an unreadable definition";
  }
  const { tokens } = tokenized;
  for (let i = 0; i < tokens.length; i += 1) {
    const found = matchModuleControlAt(tokens, i);
    if (found !== undefined) {
      return found;
    }
  }
  if (callNames(tokens).some((parts) => parts.length >= 3)) {
    return "a cross-database call";
  }
  return undefined;
}
