import {
  cap,
  colorRule,
  keyHelp,
  make,
  type PartsScreen,
  quietKey,
  say,
} from "@melodic-software/design-system";

import {
  answeredIn,
  type BlindOpening,
  type LetterPreference,
  type Reveal,
} from "../../core/blind-round.ts";
import type { PlannedOption, PlannedQuestion } from "../../core/plan.ts";
import type { Trouble } from "../answer/save-answer.ts";
import { wordsBefore } from "../navigation/overview.ts";
import { openSteps } from "../navigation/step-indicator.ts";
import { word } from "../strings.ts";
import { type BlindView, blindKeys } from "./blind-keys.ts";
import { openBlindSaving } from "./blind-saving.ts";
import { openBlindSession } from "./blind-session.ts";
import { openCheckPage } from "./check-page.ts";
import { openCloserPage } from "./closer-page.ts";
import { openQuestionPage } from "./question-page.ts";
import { openRevealPage } from "./reveal-page.ts";

interface Given {
  readonly screen: PartsScreen;
  readonly opening: BlindOpening;
  readonly trouble: HTMLElement;
  readonly tell: (trouble: Trouble | undefined) => void;
}

function followLight({ root }: PartsScreen): void {
  const light = new CSSStyleSheet();
  light.replaceSync(`@media (prefers-color-scheme: light) { ${colorRule(":host", "light")} }`);
  root.adoptedStyleSheets.push(light);
}

const besideIn = <One>(all: readonly One[], one: One, by: number): One =>
  all[(all.indexOf(one) + by + all.length) % all.length] ?? one;

export async function openBlindRound({ screen, opening, trouble, tell }: Given): Promise<void> {
  const { plan } = opening;
  const { questions } = plan;
  const [first] = questions as readonly [PlannedQuestion];
  const saver = openBlindSaving({ opening, tell, revealed: showReveal });
  const session = openBlindSession(opening.answer, saver.save);
  let view: BlindView = "start";
  let question = first;
  let option = first.options[0] as PlannedOption;
  let moment = first.moments[0]?.id;
  let isRevealed = false;

  const isOpen = ({ id }: PlannedQuestion): boolean =>
    (session.replyTo(id)?.preference ?? null) === null;
  function nextOpen(): PlannedQuestion | undefined {
    const from = questions.indexOf(question);
    return [...questions.slice(from + 1), ...questions.slice(0, from)].find(isOpen);
  }

  const before = wordsBefore(plan);
  const beginKey = cap({ words: word("overview.begin"), shortcut: word("key.enter") }, goOn, "go");
  const start = make(
    "main",
    { class: "blind-start before takes-hands", tabindex: "-1" },
    before.words,
    make("p", { class: "lead" }, word("blind.start")),
    make("div", { class: "begin" }, beginKey),
  );
  const asked = openQuestionPage({
    prefer,
    write: (words) => session.write(question.id, words),
    lookCloser,
    showMoment,
    next: goOn,
  });
  const closer = openCloserPage({ screen, prefer, step: stepOption, back: goBack });
  const check = openCheckPage({ plan, session, goToQuestion, finish });
  const pages: Partial<Record<BlindView, HTMLElement>> = {
    start,
    question: asked.node,
    closer: closer.node,
    check: check.node,
  };

  const where = make("p", { class: "strip-where" });
  const steps = openSteps(plan, goToQuestion);
  const saved = plan.isPractice
    ? make("span", { class: "is-practice" }, word("page.practice"))
    : saver.node;
  const page = make(
    "div",
    { class: "round is-blind takes-hands" },
    make(
      "header",
      { class: "strip panel" },
      where,
      questions.length > 1 ? steps.node : undefined,
      make("span", { class: "strip-kept" }, saved),
      quietKey({ words: word("strip.keys"), shortcut: "?" }, () => help.open()),
    ),
    trouble,
    ...Object.values(pages),
  );

  function prefer(preference: LetterPreference): void {
    session.prefer(question.id, preference);
    draw();
  }
  function preferNumber(number: number): void {
    const chosen = question.options[number - 1];
    if (chosen) {
      prefer({ says: "prefers", letter: chosen.id });
    }
  }
  function wordsForNext(): string | undefined {
    if (nextOpen()) {
      return word("next.question");
    }
    return isOpen(question) ? undefined : word("blind.check");
  }
  function draw(): void {
    const isInQuestion = view === "question" || view === "closer";
    const { replies } = session.now;
    const number = questions.indexOf(question) + 1;
    const isOneOfMany = isInQuestion && questions.length > 1;
    say(
      where,
      isOneOfMany
        ? word("strip.where", { number, of: questions.length })
        : word("round.answered", { done: answeredIn(replies), of: replies.length }),
    );
    steps.show(
      (one) => ({ done: isOpen(one) ? 0 : 1, of: 1 }),
      isInQuestion ? question.id : undefined,
    );
    const reply = session.replyTo(question.id);
    if (view === "question") {
      asked.show({ question, reply, moment, nextWords: wordsForNext() });
    } else if (view === "closer") {
      closer.show({ question, option, reply, moment });
    } else if (view === "check") {
      check.show();
    }
  }
  function show(next: BlindView): void {
    view = next;
    page.dataset["view"] = view;
    for (const [name, node] of Object.entries(pages)) {
      node.hidden = name !== view;
    }
    if (view !== "closer") {
      closer.wall.silence();
    }
    draw();
    pages[view]?.focus({ preventScroll: true });
  }
  function enter(next: PlannedQuestion): void {
    if (next !== question) {
      question = next;
      option = next.options[0] as PlannedOption;
      moment = next.moments[0]?.id;
    }
    show("question");
  }
  function goToQuestion(id: string): void {
    const next = questions.find((one) => one.id === id);
    if (next && !isRevealed) {
      enter(next);
    }
  }
  function goOn(): void {
    if (view === "check") {
      finish();
      return;
    }
    if (view === "start" && isOpen(question)) {
      enter(question);
      return;
    }
    const next = nextOpen();
    if (next) {
      enter(next);
    } else if (!isOpen(question)) {
      show("check");
    }
  }
  function lookCloser(letter: string): void {
    option = question.options.find(({ id }) => id === letter) ?? option;
    show("closer");
  }
  function stepOption(by: number): void {
    option = besideIn(question.options, option, by);
    draw();
  }
  function showMoment(next: string): void {
    moment = next;
    draw();
  }
  function changeMoment(): void {
    const { moments } = question;
    const at = moments.findIndex(({ id }) => id === moment);
    const next = moments[(at + 1) % moments.length];
    if (next) {
      showMoment(next.id);
    }
  }
  function goBack(): void {
    show("question");
  }
  function finish(): void {
    if (session.now.isFinished) {
      return;
    }
    steps.node.inert = true;
    check.wait();
    session.finish();
  }
  function showReveal(reveal: Reveal): void {
    if (isRevealed) {
      return;
    }
    isRevealed = true;
    steps.node.remove();
    for (const node of Object.values(pages)) {
      node.remove();
    }
    asked.dispose();
    before.dispose();
    closer.wall.dispose();
    const ending = openRevealPage({ plan, session, reveal });
    page.append(ending.node);
    view = "reveal";
    page.dataset["view"] = view;
    draw();
    ending.node.focus({ preventScroll: true });
  }

  const isWaiting = (): boolean => session.now.isFinished && !isRevealed;
  const actions = blindKeys(
    plan,
    {
      preferNumber,
      seeNoDifference: () => prefer({ says: "no-difference" }),
      write: asked.write,
      goOn,
      stepQuestion: (by) => enter(besideIn(questions, question, by)),
      stepOption,
      changeMoment,
      toggleCloser: () => show(view === "closer" ? "question" : "closer"),
      goBack,
      showStart: () => show("start"),
      help: () => help.open(),
    },
    () => (isWaiting() ? "reveal" : view),
  );
  const help = keyHelp({ actions, comfort: screen.comfort });
  followLight(screen);
  screen.listen(actions);
  await screen.ready;
  screen.add(make("div", { class: "frame" }, page), help.node);
  question = questions.find(isOpen) ?? first;
  option = question.options[0] as PlannedOption;
  moment = question.moments[0]?.id;
  show("start");
  if (opening.reveal) {
    showReveal(opening.reveal);
  }
}
