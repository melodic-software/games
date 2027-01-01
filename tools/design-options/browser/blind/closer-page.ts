import {
  cap,
  make,
  type PartsScreen,
  quietKey,
  say,
  setLatched,
} from "@melodic-software/design-system";

import type { BlindReply, LetterPreference } from "../../core/blind-round.ts";
import type { PlannedOption, PlannedQuestion } from "../../core/plan.ts";
import { hangingOf } from "../media/image-layout.ts";
import { openWall } from "../media/image-viewer.ts";
import { openMoments } from "../options/moment-picker.ts";
import { word } from "../strings.ts";
import { choiceWords, isPreferred, noDifferenceKey } from "./question-page.ts";

interface Given {
  readonly screen: PartsScreen;
  readonly prefer: (preference: LetterPreference) => void;
  readonly showMoment: (moment: string) => void;
  readonly step: (by: number) => void;
  readonly back: () => void;
}
interface Shown {
  readonly question: PlannedQuestion;
  readonly option: PlannedOption;
  readonly reply: BlindReply | undefined;
  readonly moment: string | undefined;
}

export function openCloserPage({ screen, prefer, showMoment, step, back }: Given) {
  let letter = "";
  const wall = openWall({
    screen,
    play: () => undefined,
    clicked: () => undefined,
    moved: () => undefined,
  });
  const name = make("h1", { class: "title", "aria-live": "polite" });
  const moments = openMoments(showMoment);
  const told = make("p", { class: "blind-told", role: "status" });
  const key = cap({ words: "" }, () => prefer({ says: "prefers", letter }), "latch");
  const sameKey = cap(
    { words: word("blind.noDifference"), shortcut: noDifferenceKey },
    () => prefer({ says: "no-difference" }),
    "latch",
  );
  const panel = make(
    "section",
    { class: "answer panel takes-hands", "aria-label": word("answer.yours") },
    make("header", {}, name, moments.node),
    make(
      "div",
      { class: "blind-steps" },
      quietKey({ words: word("blind.lastOption"), shortcut: "←" }, () => step(-1)),
      quietKey({ words: word("blind.nextOption"), shortcut: "→" }, () => step(1)),
    ),
    key,
    sameKey,
    told,
    cap({ words: word("blind.back"), shortcut: word("key.esc") }, back),
  );
  const node = make("main", { class: "stage blind-closer", tabindex: "-1" }, ...wall.cells, panel);
  return {
    node,
    wall,
    show({ question, option, reply, moment }: Shown): void {
      letter = option.id;
      node.dataset["pictures"] = String(hangingOf(question, option, moment).length);
      wall.show(question, option, moment);
      say(name, letter);
      node.setAttribute("aria-label", word("blind.closer", { letter }));
      moments.show(question, moment, option);
      say(key.querySelector(".cap-words") as Element, word("blind.prefer", { letter }));
      setLatched(key, isPreferred(reply, letter));
      setLatched(sameKey, reply?.preference?.says === "no-difference");
      say(told, choiceWords(question, reply));
    },
  };
}
