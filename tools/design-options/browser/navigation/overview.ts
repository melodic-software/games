import { cap, make, say, setWords, softEnd } from "@melodic-software/design-system";

import { type DesignAnswer, hasBegun, type Place } from "../../core/answer.ts";
import { progressIn } from "../../core/navigation.ts";
import { everyOption, type Plan, type PlannedQuestion } from "../../core/plan.ts";
import { fitRows, fitTiles } from "../options/fit-tiles.ts";
import { optionTile } from "../options/option-tile.ts";
import { word } from "../strings.ts";
import { goneIn } from "../summary/kept-parts.ts";

interface Given {
  readonly plan: Plan;
  readonly go: (place: Place) => void;
  readonly goToQuestion: (question: string) => void;
  readonly begin: () => void;
  readonly seeGone: () => void;
}

const listOf = (lines: readonly string[]): HTMLElement =>
  make("ul", {}, ...lines.map((line) => make("li", {}, line)));

function openMore(lines: readonly string[]): HTMLElement {
  const more = make(
    "details",
    { class: "later" },
    make("summary", {}, word("overview.more")),
    listOf(lines),
  );
  more.addEventListener("toggle", () => {
    if (more.open) {
      more.scrollIntoView({ block: "nearest" });
    }
  });
  return more;
}

export function wordsBefore({ title, purpose, before, more }: Plan, only?: PlannedQuestion) {
  const words = make(
    "div",
    { class: "before-words" },
    make("h1", {}, only?.question ?? title),
    purpose ? make("p", { class: "purpose" }, purpose) : undefined,
    only?.moment ? make("p", { class: "lead" }, only.moment) : undefined,
    ...(before.length > 0 ? [make("h2", {}, word("overview.before")), listOf(before)] : []),
    more.length > 0 ? openMore(more) : undefined,
  );
  return { words, dispose: softEnd(words) };
}

/** Where a round begins: what a person must know, and every question with its pictures. */
export function openOverview({ plan, go, goToQuestion, begin, seeGone }: Given) {
  const only = plan.questions.length === 1 ? plan.questions[0] : undefined;
  const preparing = make("p", { class: "getting-ready", role: "status" });
  const questions = make("div", { class: "questions" });
  const list = make("div", { class: "questions-place" }, questions);
  const stopList = softEnd(list);
  const most = Math.max(...plan.questions.map(({ options }) => options.length));
  const fitting = only
    ? fitTiles({ place: list, tiles: questions })
    : fitRows({ place: list, tiles: questions }, { rows: plan.questions.length, most });
  const before = wordsBefore(plan, only);
  const beginKey = cap({ words: "", shortcut: word("key.enter") }, begin, "go");
  const gone = make(
    "p",
    { class: "gone" },
    `${word("overview.gone")} `,
    make("button", { type: "button", class: "more", onclick: seeGone }, word("overview.seeGone")),
  );
  const node = make(
    "article",
    { class: `overview takes-hands${only ? " is-one" : ""}`, tabindex: "-1" },
    make(
      "section",
      { class: "before" },
      before.words,
      gone,
      make("div", { class: "begin" }, beginKey),
      preparing,
    ),
    list,
  );
  const tilesOf = (question: PlannedQuestion, answer: DesignAnswer, wide: string): HTMLElement[] =>
    everyOption({ questions: [question] }).map((one) => optionTile(one, { answer, go, wide }));
  const rowOf = (question: PlannedQuestion, index: number, answer: DesignAnswer): HTMLElement =>
    make(
      "section",
      { class: "question-row" },
      make(
        "header",
        {},
        make(
          "button",
          { type: "button", class: "question-name", onclick: () => goToQuestion(question.id) },
          word("overview.question", { number: index + 1, question: question.question }),
        ),
        make(
          "span",
          { class: "question-count" },
          word("round.answered", progressIn([question], answer)),
        ),
      ),
      make("div", { class: "tiles" }, ...tilesOf(question, answer, "18vw")),
    );
  return {
    node,
    dispose(): void {
      before.dispose();
      stopList();
      fitting.dispose();
    },
    show(answer: DesignAnswer): void {
      setWords(beginKey, word(hasBegun(answer) ? "overview.goOn" : "overview.begin"));
      gone.hidden = goneIn(plan, answer).length === 0;
      questions.replaceChildren(
        ...(only
          ? tilesOf(only, answer, "32vw")
          : plan.questions.map((question, index) => rowOf(question, index, answer))),
      );
      fitting.fit();
    },
    showPreparing: (words: string | undefined): void => say(preparing, words ?? ""),
  };
}
