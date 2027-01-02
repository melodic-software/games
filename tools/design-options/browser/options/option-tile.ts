import { icon, make } from "@melodic-software/design-system";

import { type DesignAnswer, optionIn, type Place, type Verdict } from "../../core/answer.ts";
import { markOf } from "../../core/marks.ts";
import {
  faceOf,
  type PlacedOption,
  type PlannedQuestion,
  type PlannedShow,
} from "../../core/plan.ts";
import { word } from "../strings.ts";
import { smallPicture } from "./thumbnail.ts";

interface Look {
  readonly answer: DesignAnswer;
  readonly go: (place: Place) => void;
  readonly wide: string;
  readonly moment?: string | undefined;
  readonly saysOpen?: boolean;
}

/** The sign of an answer, or an empty place for one. */
export const verdictSign = (verdict: Verdict | null | undefined): HTMLElement =>
  make(
    "span",
    {
      class: "sign",
      "data-verdict": verdict ?? "",
      title: verdict ? word(`verdict.${verdict}`) : undefined,
    },
    verdict ? icon(markOf[verdict].icon) : undefined,
  );

/** An answer as its sign and its word. */
export const verdictLabel = (verdict: Verdict): HTMLElement =>
  make(
    "span",
    { class: "verdict-sign", "data-verdict": verdict },
    verdictSign(verdict),
    make("span", { class: "verdict-word" }, word(`verdict.${verdict}`)),
  );

function kindOf({ options }: PlannedQuestion, show: PlannedShow | undefined): string | undefined {
  const faces = options.map((option) => faceOf(option)?.isLive);
  if (!show || !faces.includes(true) || !faces.includes(false)) {
    return undefined;
  }
  return word(show.isLive ? "option.live" : "option.goal");
}

/** An option as a picture with its name, which opens it. */
export function optionTile(
  { question, option, place }: PlacedOption,
  { answer, go, wide, moment, saysOpen = false }: Look,
): HTMLElement {
  const show = faceOf(option, moment);
  const kind = kindOf(question, show);
  const verdict = optionIn(answer, place)?.verdict;
  const isStillOpen = !verdict && saysOpen && !option.isToday;
  return make(
    "button",
    { type: "button", class: "tile", onclick: () => go(place) },
    make(
      "span",
      { class: "tile-picture" },
      smallPicture(show, { wide }),
      kind ? make("small", { class: "badge" }, kind) : undefined,
    ),
    make(
      "span",
      { class: "tile-name" },
      make("kbd", {}, String(question.options.indexOf(option) + 1)),
      make("b", {}, option.name),
      verdict ? verdictLabel(verdict) : undefined,
      isStillOpen
        ? make("span", { class: "verdict-sign is-open" }, word("verdict.open"))
        : undefined,
    ),
  );
}
