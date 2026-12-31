import { fader, make, say as write } from "@melodic-software/design-system";
import { digits, withUnit } from "@melodic-software/tuning-panel";

import { word } from "../../strings.ts";
import type { ViewOfKind } from "./ask-view.ts";

export const number: ViewOfKind<"number"> = (
  { question, min, max, step, unit, suggest },
  { say },
) => {
  const read = (value: number): string => withUnit(digits(step, value), unit);
  const value = make("output", { class: "figures" });
  const slide = fader({
    name: question,
    scale: { min, max, step },
    now: min,
    read,
    change: (next) => say({ answer: next }),
    look: "small",
  });
  const about =
    suggest && word("request.suggestedAnswer", { answer: read(suggest.answer), why: suggest.why });
  return {
    node: make("div", { class: "slide", title: word("request.slideHelp") }, slide.node, value),
    more: about ? [make("p", { class: "suggested" }, about)] : [],
    hint: word("request.moveSlider"),
    show({ answer }) {
      slide.show(Number(answer ?? min));
      write(value, answer === undefined ? "" : read(Number(answer)));
    },
  };
};
