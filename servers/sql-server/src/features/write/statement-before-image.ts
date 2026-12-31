import { isSemicolon, type SqlToken, tokenizeOrRefuse } from "../../kernel/policy/statement.ts";
import { isWord, readNameAt, skipTableHint, skipTop } from "../../kernel/policy/tokens.ts";
import type { WriteKind } from "./sql.ts";
import { findTopLevelToken, lex, mainWordIndex, place } from "./statement-check.ts";
import { resolveFromAlias } from "./statement-from-alias.ts";

export interface BeforeImageCapturePlan {
  readonly probeSql: string;
  readonly withAction: boolean;
  outputSql(tableVar: string): string;
}

function outputInsertIndex(
  body: readonly SqlToken[],
  kind: WriteKind,
  afterTarget: number,
): number {
  if (kind === "DELETE") {
    return skipTableHint(body, afterTarget);
  }
  if (kind === "MERGE") {
    return findTopLevelToken(body, afterTarget, (t) => isWord(t, "OPTION"));
  }
  const setIndex = findTopLevelToken(body, afterTarget, (t) => isWord(t, "SET"));
  if (setIndex === body.length) {
    return body.length;
  }
  return findTopLevelToken(body, setIndex + 1, (t) => isWord(t, "FROM", "WHERE", "OPTION"));
}

function resolveCaptureTarget(
  text: string,
  body: readonly SqlToken[],
  main: number,
  kind: WriteKind,
): { readonly resolvedTarget: string; readonly afterTarget: number } {
  let targetStart = skipTop(body, main + 1);
  if (
    (kind === "DELETE" && isWord(body[targetStart], "FROM")) ||
    (kind === "MERGE" && isWord(body[targetStart], "INTO"))
  ) {
    targetStart += 1;
  }
  const { parts: targetParts, next: afterTarget } = readNameAt(body, targetStart);
  if (targetParts.length === 0) {
    throw new Error("cannot prepare before-image capture: missing target table");
  }
  const rawTarget = text.slice(body[targetStart]?.start ?? 0, body[afterTarget - 1]?.end ?? 0);
  const firstPart = targetParts[0];
  const resolvedTarget =
    (kind === "UPDATE" || kind === "DELETE") && targetParts.length === 1 && firstPart !== undefined
      ? (resolveFromAlias(text, body, afterTarget, firstPart) ?? rawTarget)
      : rawTarget;
  return { resolvedTarget, afterTarget };
}

interface OutputSqlBuilderInput {
  readonly text: string;
  readonly tokens: readonly SqlToken[];
  readonly body: readonly SqlToken[];
  readonly insertAt: number;
  readonly offset: number;
  readonly withAction: boolean;
}

function createOutputSqlBuilder({
  text,
  tokens,
  body,
  insertAt,
  offset,
  withAction,
}: OutputSqlBuilderInput): (tableVar: string) => string {
  return (tableVar) => {
    const clause = withAction
      ? `OUTPUT $action, deleted.* INTO ${tableVar}`
      : `OUTPUT deleted.* INTO ${tableVar}`;
    const prevChar = offset > 0 ? (text[offset - 1] ?? "") : "";
    const prefix = insertAt === body.length || (offset > 0 && !/\s/u.test(prevChar)) ? "\n" : "";
    const suffix = insertAt < body.length ? " " : "";
    const candidate = place(text, tokens, insertAt, lex(clause), {
      offset,
      insert: `${prefix}${clause}${suffix}`,
    });
    if (candidate === undefined) {
      throw new Error("the server could not place the before-image OUTPUT clause");
    }
    return candidate;
  };
}

export function prepareBeforeImageCapture(
  statement: unknown,
  kind: WriteKind,
): Readonly<BeforeImageCapturePlan> | undefined {
  if (kind === "INSERT") {
    return undefined;
  }
  const text = String(statement);
  const strict = tokenizeOrRefuse(text, { strict: true, offsets: true });
  if ("refusal" in strict) {
    throw new Error(`cannot prepare before-image capture: ${strict.refusal.reason}`);
  }
  const { tokens } = strict;
  const terminated = isSemicolon(tokens.at(-1));
  const body = terminated ? tokens.slice(0, -1) : tokens;
  const main = mainWordIndex(body);
  if (main < 0) {
    throw new Error("cannot prepare before-image capture: missing DML keyword");
  }

  const withPrefix = main > 0 ? text.slice(0, body[main]?.start ?? 0).trim() : "";
  const { resolvedTarget, afterTarget } = resolveCaptureTarget(text, body, main, kind);
  const probeSql =
    withPrefix === ""
      ? `SELECT * FROM ${resolvedTarget}`
      : `${withPrefix} SELECT * FROM ${resolvedTarget}`;
  const insertAt = outputInsertIndex(body, kind, afterTarget);
  const offset =
    insertAt < body.length
      ? (body[insertAt]?.start ?? text.length)
      : terminated
        ? (tokens.at(-1)?.start ?? text.length)
        : text.length;
  const withAction = kind === "MERGE";

  return Object.freeze({
    probeSql,
    withAction,
    outputSql: createOutputSqlBuilder({ text, tokens, body, insertAt, offset, withAction }),
  });
}
