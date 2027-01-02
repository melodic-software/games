import { cap, make, quietKey, say, setLatched, setWords } from "@melodic-software/design-system";

import type { BlindReply, LetterPreference } from "../../core/blind-round.ts";
import { faceOf, type PlannedOption, type PlannedQuestion, showsAt } from "../../core/plan.ts";
import { putWords, wordsField } from "../answer/text-area.ts";
import { fitTiles } from "../options/fit-tiles.ts";
import { openMoments } from "../options/moment-picker.ts";
import { smallPicture } from "../options/thumbnail.ts";
import { word } from "../strings.ts";
import { openSounds } from "./sounds.ts";

interface Given {
  readonly prefer: (preference: LetterPreference) => void;
  readonly write: (words: string) => void;
  readonly lookCloser: (letter: string) => void;
  readonly showMoment: (moment: string) => void;
  readonly next: () => void;
}
interface Shown {
  readonly question: PlannedQuestion;
  readonly reply: BlindReply | undefined;
  readonly moment: string | undefined;
  readonly nextWords: string | undefined;
  readonly isLoading: boolean;
  readonly obstacle: string | undefined;
}

const capInUnits = 3.5;
export const noDifferenceKey = "0";

export const isPreferred = (reply: BlindReply | undefined, letter: string): boolean =>
  reply?.preference?.says === "prefers" && reply.preference.letter === letter;

export function choiceWords({ options }: PlannedQuestion, reply: BlindReply | undefined): string {
  const { preference = null } = reply ?? {};
  if (preference === null) {
    return word(options.length > 2 ? "blind.ask.many" : "blind.ask.two");
  }
  return preference.says === "prefers"
    ? word("blind.says.prefers", { letter: preference.letter })
    : word("blind.says.no-difference");
}

export function openQuestionPage({ prefer, write, lookCloser, showMoment, next }: Given) {
  const title = make("h1");
  const lead = make("p", { class: "lead" });
  const moments = openMoments(showMoment);
  const tiles = make("div", { class: "blind-tiles" });
  const sameKey = cap(
    { words: word("blind.noDifference"), shortcut: noDifferenceKey },
    () => prefer({ says: "no-difference" }),
    "latch",
  );
  const told = make("p", { class: "blind-told", role: "status" });
  const field = wordsField(
    { "aria-label": word("answer.words"), placeholder: word("blind.why"), rows: "1" },
    write,
  );
  const nextKey = cap({ words: "", shortcut: word("key.enter") }, next, "go");
  const choices = make("div", { class: "blind-choices", role: "group" }, tiles, sameKey);
  const node = make(
    "main",
    { class: "blind-question takes-hands", tabindex: "-1" },
    make("header", {}, make("div", { class: "blind-words" }, title, lead), moments.node),
    choices,
    make(
      "section",
      { class: "blind-answer panel", "aria-label": word("answer.yours") },
      told,
      field,
      nextKey,
    ),
  );
  const fitting = fitTiles({ place: tiles, tiles, underInUnits: capInUnits });
  const sounds = openSounds(tiles);
  let hung = "";
  let caps: {
    readonly letter: string;
    readonly tile: HTMLElement;
    readonly key: HTMLButtonElement;
  }[] = [];

  function tileOf(option: PlannedOption, index: number, moment: string | undefined) {
    const { id: letter } = option;
    const key = cap(
      { words: word("blind.prefer", { letter }), shortcut: String(index + 1) },
      () => prefer({ says: "prefers", letter }),
      "latch",
    );
    const face = faceOf(option, moment);
    const count = showsAt(option, moment).length;
    const shown = count > 1 ? word("blind.shown", { count }) : "";
    const closer = word("blind.closer", { letter });
    const look =
      face?.kind === "sound"
        ? [
            sounds.playerFor(face),
            quietKey({ words: closer, class: "blind-sound-look" }, () => lookCloser(letter)),
          ]
        : [
            make(
              "button",
              {
                type: "button",
                class: "blind-look",
                "aria-label": shown ? `${closer}. ${shown}` : closer,
                onclick: () => lookCloser(letter),
              },
              smallPicture(face, { wide: "50vw" }),
            ),
          ];
    const seen = make("div", { class: "blind-seen" }, ...look, shown && make("small", {}, shown));
    const tile = make(
      "div",
      { class: "blind-tile", role: "group", "aria-label": letter },
      seen,
      key,
    );
    return { letter, tile, key };
  }
  function hang(question: PlannedQuestion, moment: string | undefined): void {
    const set = `${question.id}/${moment}`;
    if (hung !== set) {
      hung = set;
      sounds.dispose();
      caps = question.options.map((option, index) => tileOf(option, index, moment));
      tiles.replaceChildren(...caps.map(({ tile }) => tile));
    }
    fitting.fit();
  }
  return {
    node,
    tiles,
    sounds,
    dispose(): void {
      fitting.dispose();
      sounds.dispose();
    },
    write: () => field.focus({ preventScroll: true }),
    hang,
    show({ question, reply, moment, nextWords, isLoading, obstacle }: Shown): void {
      say(title, question.question);
      say(lead, question.moment);
      choices.setAttribute("aria-label", question.question);
      moments.show(question, moment);
      choices.setAttribute("aria-busy", String(isLoading));
      for (const { letter, tile, key } of caps) {
        setLatched(key, isPreferred(reply, letter));
        key.disabled = obstacle !== undefined;
        tile.toggleAttribute("data-chosen", isPreferred(reply, letter));
      }
      setLatched(sameKey, reply?.preference?.says === "no-difference");
      sameKey.disabled = obstacle !== undefined;
      const isOpen = (reply?.preference ?? null) === null;
      const canChange = isOpen ? "" : ` ${word("blind.untilTheEnd")}`;
      say(told, obstacle ?? `${choiceWords(question, reply)}${canChange}`);
      putWords(field, reply?.words ?? "");
      nextKey.hidden = nextWords === undefined;
      setWords(nextKey, nextWords ?? "");
      nextKey.classList.toggle("go", !isOpen);
    },
  };
}
