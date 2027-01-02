import { make } from "@melodic-software/design-system";

import { type DesignAnswer, optionIn, type Place } from "../../core/answer.ts";
import { everyOption, faceOf, type PlacedOption, type PlannedQuestion } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { verdictSign } from "./option-tile.ts";
import { smallPicture } from "./thumbnail.ts";

interface Shown {
  readonly question: PlannedQuestion;
  readonly answer: DesignAnswer;
  readonly current: string | undefined;
  readonly isPlaying: boolean;
}

/** The options of one question in a row, as small pictures that say what was answered. */
export function openOptionRow(go: (place: Place) => void) {
  const node = make("nav", { class: "options", "aria-label": word("strip.options") });
  let shownQuestion = "";
  let cells: { readonly one: PlacedOption; readonly cell: HTMLElement; sign: HTMLElement }[] = [];

  function hang(question: PlannedQuestion): void {
    shownQuestion = question.id;
    cells = everyOption({ questions: [question] }).map((one, index) => {
      const sign = verdictSign(null);
      const cell = make(
        "button",
        { type: "button", class: "option", title: one.option.name, onclick: () => go(one.place) },
        smallPicture(faceOf(one.option), { isClose: true, wide: "80px" }),
        make("b", { class: "badge" }, String(index + 1)),
        sign,
      );
      return { one, cell, sign };
    });
    node.replaceChildren(...cells.map(({ cell }) => cell));
  }
  return {
    node,
    show({ question, answer, current, isPlaying }: Shown): void {
      if (shownQuestion !== question.id) {
        hang(question);
      }
      for (const own of cells) {
        const { one, cell, sign } = own;
        const { option, place } = one;
        const verdict = optionIn(answer, place)?.verdict;
        const { name } = option;
        cell.setAttribute("aria-current", String(option.id === current));
        cell.setAttribute(
          "aria-label",
          verdict ? word("strip.option", { name, verdict: word(`verdict.${verdict}`) }) : name,
        );
        cell.toggleAttribute("disabled", isPlaying && !option.canBePlayed);
        if (sign.dataset["verdict"] !== (verdict ?? "")) {
          own.sign = verdictSign(verdict);
          sign.replaceWith(own.sign);
        }
      }
    },
  };
}
