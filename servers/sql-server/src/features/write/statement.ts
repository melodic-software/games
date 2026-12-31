import { assertExpectedRows } from "../../kernel/config/semantics.ts";
import { refuse, type StatementRefusal, tokenizeOrRefuse } from "../../kernel/policy/statement.ts";
import { isWord } from "../../kernel/policy/tokens.ts";
import type { WriteKind } from "./sql.ts";
import {
  type BeforeImageCapturePlan,
  prepareBeforeImageCapture,
} from "./statement-before-image.ts";
import { checkWriteStatement, lex, mainWordIndex, place } from "./statement-check.ts";

export { type BeforeImageCapturePlan, checkWriteStatement, prepareBeforeImageCapture };

export type PreparedWrite =
  | Readonly<{
      readonly ok: true;
      readonly statement: string;
      readonly bound: number;
      readonly kind: WriteKind;
      readonly terminated: boolean;
    }>
  | StatementRefusal;

export function prepareWrite(
  sql: unknown,
  { expectedRows }: { readonly expectedRows?: unknown } = {},
): PreparedWrite {
  const checked = checkWriteStatement(sql);
  if (!checked.ok) {
    return checked;
  }
  assertExpectedRows(expectedRows as number);
  const rows = expectedRows as number;
  const text = String(sql);
  const strict = tokenizeOrRefuse(text, { strict: true, offsets: true });
  if ("refusal" in strict) {
    return strict.refusal;
  }
  const { tokens } = strict;
  const body = checked.terminated ? tokens.slice(0, -1) : tokens;
  const main = mainWordIndex(body);
  const mainToken = body[main];
  if (mainToken === undefined) {
    return refuse("the server could not locate the write keyword");
  }
  const kind = mainToken.value as WriteKind;
  if (isWord(body[main + 1], "TOP")) {
    return refuse(`the server sets the row bound; remove TOP from the ${kind}`);
  }

  const bound = rows + 1;
  const top = `TOP (${bound})`;
  const bounded = place(text, tokens, main + 1, lex(top), {
    offset: mainToken.end ?? 0,
    insert: ` ${top}`,
  });
  if (bounded === undefined) {
    return refuse("the server could not place the row bound");
  }
  return Object.freeze({
    ok: true,
    statement: bounded,
    bound,
    kind,
    terminated: checked.terminated,
  });
}
