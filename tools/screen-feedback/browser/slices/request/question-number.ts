import { make } from "@melodic-software/design-system";
import { digits, withUnit } from "@melodic-software/tuning-values/value.ts";

import { word } from "../../strings.ts";
import type { ViewOfKind } from "./question-view.ts";
import { slideOf } from "./slide.ts";

export const number: ViewOfKind<"number"> = (
  { question, min, max, step, unit, suggestion },
  { say },
) => {
  const read = (value: number): string => withUnit(digits(step, value), unit);
  const slide = slideOf({
    name: question,
    scale: { min, max, step },
    start: min,
    help: word("request.slideHelp"),
    read,
    change: (next) => say({ answer: next }),
  });
  const about =
    suggestion &&
    word("request.suggestedAnswer", { answer: read(suggestion.answer), why: suggestion.why });
  return {
    node: slide.node,
    more: about ? [make("p", { class: "suggested" }, about)] : [],
    hint: word("request.moveSlider"),
    show: ({ answer }) => slide.show(answer === undefined ? undefined : Number(answer)),
  };
};
