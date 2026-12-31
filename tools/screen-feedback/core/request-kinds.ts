import type { KindName, QuestionByKind, RequestKind } from "./request-kinds/kind.ts";
import { mark } from "./request-kinds/mark.ts";
import { multiSelect } from "./request-kinds/multi-select.ts";
import { number } from "./request-kinds/number.ts";
import { singleSelect } from "./request-kinds/single-select.ts";
import { text } from "./request-kinds/text.ts";

export const requestKinds: { readonly [Name in KindName]: RequestKind<Name> } = {
  "single-select": singleSelect,
  "multi-select": multiSelect,
  number,
  text,
  mark,
};

export const kindOf = <Name extends KindName>(
  question: QuestionByKind[Name] & { readonly kind: Name },
): RequestKind<Name> => requestKinds[question.kind];
