import { make, type RadioGroup, radioGroup } from "@melodic-software/design-system";

import { hasMoments, type PlannedOption, type PlannedQuestion } from "../../core/plan.ts";
import { word } from "../strings.ts";

/** Lets a person change between the moments of a question. Without moments there is nothing to see. */
export function openMoments(choose: (moment: string) => void) {
  const node = make("div", { class: "moments" });
  let shown: { readonly question: string; readonly radioGroup: RadioGroup<string> } | undefined;

  function radioGroupOf({ id, moments }: PlannedQuestion): RadioGroup<string> {
    if (shown?.question !== id) {
      const options = moments.map((moment) => ({ value: moment.id, words: moment.name }));
      shown = {
        question: id,
        radioGroup: radioGroup<string>({ name: word("option.moment"), options, now: "", choose }),
      };
      node.replaceChildren(shown.radioGroup.node);
    }
    return shown.radioGroup;
  }
  return {
    node,
    show(question: PlannedQuestion, moment = "", only?: PlannedOption): void {
      node.hidden = question.moments.length === 0 || (only !== undefined && !hasMoments(only));
      if (!node.hidden) {
        radioGroupOf(question).show(moment);
      }
    },
  };
}
