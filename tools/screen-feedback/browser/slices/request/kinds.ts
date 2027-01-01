import type { KindName, QuestionByKind } from "#core/request-kinds/kind.ts";

import { mark } from "./question-mark.ts";
import { number } from "./question-number.ts";
import { multiSelect, singleSelect } from "./question-options.ts";
import { text } from "./question-text.ts";
import type { QuestionActs, QuestionView, ViewOfKind } from "./question-view.ts";

const views: { readonly [Name in KindName]: ViewOfKind<Name> } = {
  "single-select": singleSelect,
  "multi-select": multiSelect,
  number,
  text,
  mark,
};

export const viewOf = <Name extends KindName>(
  question: QuestionByKind[Name] & { readonly kind: Name },
  acts: QuestionActs,
): QuestionView => views[question.kind](question, acts);
