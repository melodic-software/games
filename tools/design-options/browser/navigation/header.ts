import { cap, make, quietKey, say } from "@melodic-software/design-system";

import type { DesignAnswer, Place } from "../../core/answer.ts";
import { pageKey } from "../../core/marks.ts";
import { progressIn } from "../../core/navigation.ts";
import type { Plan, PlannedQuestion } from "../../core/plan.ts";
import { openOptionRow } from "../options/option-row.ts";
import { word } from "../strings.ts";
import { openSteps } from "./step-indicator.ts";

export type View = "start" | "beside" | "answering" | "playing" | "result";
interface Given {
  readonly plan: Plan;
  readonly go: (place: Place) => void;
  readonly goToQuestion: (question: string) => void;
  readonly start: () => void;
  readonly help: () => void;
  readonly result: () => void;
  readonly back: () => void;
  readonly press: (command: string) => void;
  readonly saving: HTMLElement;
}
interface Shown {
  readonly question: PlannedQuestion;
  readonly option: string;
  readonly answer: DesignAnswer;
  readonly view: View;
}

function openHeading() {
  const node = make("p", { class: "strip-question", role: "status" });
  const fit = (): void => {
    node.classList.remove("is-long");
    node.classList.toggle("is-long", node.scrollWidth > node.clientWidth);
  };
  const seen = new ResizeObserver(fit);
  seen.observe(node);
  return {
    node,
    dispose: () => seen.disconnect(),
    show(words: string): void {
      say(node, words);
      node.title = words;
      fit();
    },
  };
}

/** Where a person is, the options with what was said about them, and how far the round is. */
export function openStrip({ plan, goToQuestion, ...given }: Given) {
  const hasMany = plan.questions.length > 1;
  const where = make("p", { class: "strip-where" });
  const heading = openHeading();
  const steps = openSteps(plan, goToQuestion);
  const options = openOptionRow(given.go);
  const keys = quietKey({ words: word("strip.keys"), shortcut: "?" }, given.help);
  const startKey = quietKey({ words: word("strip.all"), shortcut: pageKey.start }, given.start);
  const resultKey = cap(
    { words: word("strip.result"), shortcut: pageKey.result },
    given.result,
    "small",
  );
  const backKey = cap(
    { words: word("strip.back"), shortcut: word("key.esc") },
    given.back,
    "small",
  );
  const gameKeys = make(
    "div",
    { class: "while-playing" },
    ...(plan.game?.commands ?? []).map(({ id, words, key }) =>
      quietKey({ words, ...(key && { shortcut: key }) }, () => given.press(id)),
    ),
  );
  const kept = plan.isPractice
    ? make("span", { class: "is-practice" }, word("page.practice"))
    : given.saving;
  const node = make(
    "header",
    { class: "strip panel takes-hands" },
    make(
      "div",
      { class: "strip-words" },
      make("div", { class: "strip-line" }, where, hasMany ? steps.node : undefined),
      heading.node,
    ),
    options.node,
    make("span", { class: "strip-room" }),
    make("span", { class: "strip-kept" }, kept),
    gameKeys,
    keys,
    hasMany ? startKey : undefined,
    resultKey,
    backKey,
  );

  function whereNow({ question, answer }: Shown, isInQuestion: boolean): string {
    if (!isInQuestion) {
      return word("round.answered", progressIn(plan.questions, answer));
    }
    const number = plan.questions.indexOf(question) + 1;
    return hasMany
      ? word("strip.where", { number, of: plan.questions.length })
      : word("round.answered", progressIn([question], answer));
  }
  function headingNow({ question, option, view }: Shown): string {
    if (view === "answering") {
      return question.question;
    }
    if (view === "playing") {
      return question.options.find(({ id }) => id === option)?.name ?? "";
    }
    return view === "start" ? "" : plan.title;
  }

  return {
    node,
    dispose: heading.dispose,
    escape: (isTaken: boolean): void => {
      backKey.classList.toggle("no-shortcuts", isTaken);
    },
    show(shown: Shown): void {
      const { question, option, answer, view } = shown;
      const isPlaying = view === "playing";
      const isOnOption = view === "answering" || isPlaying;
      const isInQuestion = view === "beside" || isOnOption;
      say(where, whereNow(shown, isInQuestion));
      heading.show(headingNow(shown));
      steps.show((one) => progressIn([one], answer), isInQuestion ? question.id : undefined);
      const current = isOnOption ? option : undefined;
      options.show({ question, answer, current, isPlaying });
      options.node.hidden = !isInQuestion;
      keys.hidden = isPlaying;
      startKey.hidden = isPlaying || view === "start";
      gameKeys.hidden = !isPlaying;
      resultKey.hidden =
        isPlaying || view === "result" || progressIn(plan.questions, answer).done === 0;
      backKey.hidden = !isPlaying && view !== "result";
    },
  };
}
