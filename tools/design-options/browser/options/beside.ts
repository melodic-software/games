import { button, make, say, setWords } from "@melodic-software/design-system";

import type { DesignAnswer, Place } from "../../core/answer.ts";
import { everyOption, type PlannedQuestion } from "../../core/plan.ts";
import { word } from "../strings.ts";
import { fitTiles } from "./fit-tiles.ts";
import { openMoments } from "./moment-picker.ts";
import { optionTile } from "./option-tile.ts";

interface Given {
  readonly go: (place: Place) => void;
  readonly showMoment: (moment: string) => void;
  readonly next: () => void;
}
interface Shown {
  readonly question: PlannedQuestion;
  readonly answer: DesignAnswer;
  readonly moment: string | undefined;
  readonly nextWords: string;
}

const leastPixelsBetween = 24;
const leastPixelsForWords = 420;

/** All options of one question side by side, with where to look. */
export function openBeside({ go, showMoment, next }: Given) {
  const title = make("h1");
  const lead = make("p", { class: "lead" });
  const nextKey = button({ words: "", shortcut: word("key.enter") }, next, "go");
  const moments = openMoments(showMoment);
  const tiles = make("div", { class: "beside-tiles" });
  const wordsPlace = make("div", { class: "beside-words" }, title, lead);
  const keysPlace = make("div", { class: "beside-keys" }, moments.node, nextKey);
  const header = make("header", {}, wordsPlace, keysPlace);
  const node = make("article", { class: "beside takes-hands", tabindex: "-1" }, header, tiles);
  const align = (wide: number): void => {
    const room = header.clientWidth;
    const forWords = Math.max(
      leastPixelsForWords,
      wide - keysPlace.offsetWidth - leastPixelsBetween,
    );
    wordsPlace.style.width = `${forWords}px`;
    const free = Math.max(
      0,
      room - wordsPlace.offsetWidth - keysPlace.offsetWidth - leastPixelsBetween,
    );
    const inward = Math.max(0, (room - wide) / 2);
    const left = Math.min(free, inward);
    wordsPlace.style.translate = `${left}px 0`;
    keysPlace.style.translate = `${-Math.min(free - left, inward)}px 0`;
  };
  const fitting = fitTiles({ place: tiles, tiles, laid: align });

  return {
    node,
    dispose: fitting.dispose,
    show({ question, answer, moment, nextWords }: Shown): void {
      say(title, question.question);
      say(lead, question.moment);
      setWords(nextKey, nextWords);
      moments.show(question, moment);
      tiles.replaceChildren(
        ...everyOption({ questions: [question] }).map((one) =>
          optionTile(one, { answer, go, moment, wide: "50vw" }),
        ),
      );
      fitting.fit();
    },
  };
}
