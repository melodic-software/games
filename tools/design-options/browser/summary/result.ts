import { button, make, say, softEnd, unitOf } from "@melodic-software/design-system";

import { type DesignAnswer, optionIn, type Place } from "../../core/answer.ts";
import { askedOptions, type Plan, type PlannedQuestion } from "../../core/plan.ts";
import { spokenIn } from "../answer/answer-text.ts";
import { putWords, wordsField } from "../answer/text-area.ts";
import { middleSpot, shareOf } from "../media/piece.ts";
import { closeLook } from "../media/zoomed-image.ts";
import { optionTile, verdictLabel } from "../options/option-tile.ts";
import { word } from "../strings.ts";
import { goneIn, type Kept, keptIn, rankedIn } from "./kept-parts.ts";

interface Given {
  readonly plan: Plan;
  readonly go: (place: Place) => void;
  readonly write: (words: string) => void;
  readonly finish: () => void;
}

const [wholeInUnits, nearInUnits] = [6, 24];
const fewestColumns = 2;
const [mostColumnsAlone, mostColumns] = [3, 4];

function foldedWords(spoken: string) {
  const text = make("p", { class: "said-text" }, spoken);
  const more = make("button", { type: "button", class: "more", hidden: true });
  const place = make("div", { class: "said-more" }, text, more);
  let isOpen = false;
  const look = (): void => {
    text.classList.toggle("folded", !isOpen);
    more.hidden = !isOpen && text.scrollHeight <= text.clientHeight + 1;
    say(more, word(isOpen ? "result.less" : "result.more"));
    more.setAttribute("aria-expanded", String(isOpen));
  };
  more.addEventListener("click", () => {
    isOpen = !isOpen;
    look();
  });
  const seen = new ResizeObserver(look);
  seen.observe(place);
  return { node: place, dispose: () => seen.disconnect() };
}

function nearLook({ show, spot }: Kept, unit: number): HTMLElement {
  const near = closeLook("span", "kept-near");
  const wide = (spot ? nearInUnits : wholeInUnits) * unit;
  near.show({ show, spot: show && spot ? shareOf(spot.point, show.piece) : middleSpot, wide });
  near.node.classList.toggle("whole", !spot);
  return near.node;
}

/** The end: what was said, what follows from it, and room for what no question asked. */
export function openResult({ plan, go, write, finish }: Given) {
  const isAlone = plan.questions.length === 1;
  const said = make("div", { class: "all-said" });
  const saidPlace = make("div", { class: "said-place" }, said);
  const stopSaid = softEnd(saidPlace);
  const folded: ReturnType<typeof foldedWords>[] = [];
  const forgetFolded = (): void => {
    for (const one of folded.splice(0)) {
      one.dispose();
    }
  };
  const fold = (spoken: string): HTMLElement => {
    const one = foldedWords(spoken);
    folded.push(one);
    return one.node;
  };
  const field = wordsField(
    { "aria-label": word("result.elseName"), placeholder: word("result.ask") },
    write,
  );
  field.classList.add("growing");
  const kept = make("div", { class: "kept" });
  const open = make("div", { class: "still-open" });
  const node = make(
    "article",
    { class: "result takes-hands", tabindex: "-1" },
    saidPlace,
    make(
      "aside",
      { class: "last-words panel" },
      kept,
      make("h2", {}, word("result.else")),
      field,
      open,
      button({ words: word("result.finish"), shortcut: word("key.enter") }, finish, "go"),
    ),
  );

  let gone: HTMLElement | undefined;

  function rowOf(question: PlannedQuestion, answer: DesignAnswer): HTMLElement {
    const cards = rankedIn(question, answer).map((one) => {
      const own = optionIn(answer, one.place);
      const spoken = own ? spokenIn(own) : "";
      return make(
        "div",
        { class: "said", "data-verdict": own?.verdict ?? "" },
        optionTile(one, { answer, go, wide: "24vw", saysOpen: true }),
        spoken ? fold(spoken) : undefined,
      );
    });
    return sectionOf(isAlone ? undefined : question.question, cards);
  }
  function sectionOf(
    title: string | undefined,
    cards: readonly HTMLElement[],
    about?: string,
  ): HTMLElement {
    const tiles = make("div", { class: "said-tiles" }, ...cards);
    const most = isAlone ? mostColumnsAlone : mostColumns;
    tiles.style.setProperty(
      "--columns",
      String(Math.min(most, Math.max(fewestColumns, cards.length))),
    );
    return make(
      "section",
      { class: "said-question" },
      title === undefined ? undefined : make("h2", {}, title),
      about === undefined ? undefined : make("p", { class: "lead" }, about),
      tiles,
    );
  }
  function goneRow(answer: DesignAnswer): HTMLElement | undefined {
    const cards = goneIn(plan, answer).map(({ question, own }) => {
      const spoken = spokenIn(own);
      return make(
        "div",
        { class: "said" },
        make("p", { class: "gone-question" }, question),
        make(
          "div",
          { class: "tile-name" },
          make("h3", {}, own.name),
          own.verdict ? verdictLabel(own.verdict) : undefined,
        ),
        spoken ? fold(spoken) : undefined,
      );
    });
    return cards.length > 0
      ? sectionOf(word("result.gone"), cards, word("result.gone.why"))
      : undefined;
  }
  const keptRow = (one: Kept): HTMLElement =>
    make(
      "button",
      { type: "button", class: "kept-row", onclick: () => go(one.place) },
      nearLook(one, unitOf(node)),
      make(
        "span",
        {},
        make("span", { class: "kept-words" }, one.words || word("spot.title")),
        make("span", { class: "kept-from" }, word("result.from", { name: one.from })),
      ),
    );
  function showOpen(answer: DesignAnswer): void {
    const all = askedOptions(plan).filter(({ place }) => !optionIn(answer, place)?.verdict);
    const [first] = all;
    open.hidden = !first;
    if (first) {
      open.replaceChildren(
        make("p", {}, word("result.stillOpen", { count: all.length })),
        make(
          "button",
          { type: "button", class: "more", onclick: () => go(first.place) },
          word("result.goThere"),
        ),
      );
    }
  }

  return {
    node,
    dispose(): void {
      forgetFolded();
      stopSaid();
    },
    show(answer: DesignAnswer): void {
      forgetFolded();
      putWords(field, answer.words);
      gone = goneRow(answer);
      said.replaceChildren(
        make("h1", {}, word("result.title")),
        make("p", { class: "lead" }, word("round.follows")),
        ...plan.questions.map((question) => rowOf(question, answer)),
        ...(gone ? [gone] : []),
      );
      const keep = keptIn(plan, answer);
      kept.hidden = keep.length === 0;
      kept.replaceChildren(
        make("h2", {}, word("result.kept")),
        make("div", { class: "kept-rows" }, ...keep.map(keptRow)),
      );
      showOpen(answer);
    },
    goToGone: (): void => gone?.scrollIntoView(),
  };
}
