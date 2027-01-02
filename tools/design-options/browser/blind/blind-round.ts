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
  type BlindAnswer,
  type BlindOpening,
  type BlindReceipt,
  type LetterPreference,
  type Reveal,
} from "../../core/blind-round.ts";
import { openPlaces } from "../../core/navigation.ts";
import { openSending, type Trouble } from "../answer/send-answers.ts";
import { wordsBefore } from "../navigation/overview.ts";
import { openSteps } from "../navigation/step-indicator.ts";
import { openWhereabouts } from "../navigation/whereabouts.ts";
import { word } from "../strings.ts";
import { type BlindView, blindKeys } from "./blind-keys.ts";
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

const pauseMilliseconds = 300;

export async function openBlindRound({ screen, opening, trouble, tell }: Given): Promise<void> {
  const { plan } = opening;
  const { questions } = plan;
  const { visit, drawId } = opening;
  const sending = openSending<BlindAnswer>({
    opening: { visit, drawId, round: plan.id },
    start: opening.answer,
    tell(problem) {
      if (problem && problem.kind !== "unreachable") {
        newer.close();
        stop();
      }
      tell(problem);
    },
    async arrived(_answer, response) {
      const { reveal }: BlindReceipt = await response.json();
      if (reveal && !sending.isOver) {
        showReveal(reveal);
      }
    },
  });
  const session = openBlindSession(opening.answer, (answer) =>
    sending.give(answer, pauseMilliseconds),
  );
  const isAnswered = (question: string): boolean =>
    (session.replyTo(question)?.preference ?? null) !== null;
  const places = openPlaces(plan, ({ question }) => isAnswered(question));
  const at = openWhereabouts(places);
  let view: BlindView = "start";
  let isRevealed = false;
  let isStopped = false;
  let leftAt = 0;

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
    write: (words) => session.write(at.place.question, words),
    lookCloser,
    showMoment,
    next: goOn,
  });
  const closer = openCloserPage({ screen, prefer, showMoment, step: stepOption, back: goBack });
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
    : sending.node;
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
    session.prefer(at.place.question, preference);
    draw();
  }
  function preferNumber(number: number): void {
    const chosen = at.now.question.options[number - 1];
    if (chosen) {
      prefer({ says: "prefers", letter: chosen.id });
    }
  }
  function wordsForNext(): string | undefined {
    if (places.openQuestionAfter(at.place)) {
      return word("next.question");
    }
    return isAnswered(at.place.question) ? word("blind.check") : undefined;
  }
  function draw(): void {
    const { question, option } = at.now;
    const { moment } = at;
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
      ({ id }) => ({ done: isAnswered(id) ? 1 : 0, of: 1 }),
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
  function show(next: BlindView, top = 0): void {
    if (view === "question") {
      leftAt = asked.node.scrollTop;
    }
    view = next;
    page.dataset["view"] = view;
    for (const [name, node] of Object.entries(pages)) {
      node.hidden = name !== view;
    }
    if (view !== "question") {
      asked.sounds.silence();
    }
    if (view !== "closer") {
      closer.wall.silence();
    }
    draw();
    pages[view]?.scrollTo(0, top);
    pages[view]?.focus({ preventScroll: true });
  }
  function goToQuestion(question: string): void {
    if (!isRevealed) {
      at.enter(places.firstOf(question));
      show("question");
    }
  }
  function goOn(): void {
    const { question } = at.place;
    const next = places.openQuestionAfter(at.place);
    if (view === "check") {
      finish();
    } else if (view === "start" && !isAnswered(question)) {
      goToQuestion(question);
    } else if (next !== undefined) {
      goToQuestion(next);
    } else if (isAnswered(question)) {
      show("check");
    }
  }
  function lookCloser(letter: string): void {
    at.changeOption({ ...at.place, option: letter });
    show("closer");
  }
  function stepOption(by: number): void {
    at.changeOption(places.optionBeside(at.place, by));
    draw();
  }
  function showMoment(moment: string): void {
    at.showMoment(moment);
    draw();
  }
  function changeMoment(): void {
    const { nextMoment } = at;
    if (nextMoment !== undefined) {
      showMoment(nextMoment);
    }
  }
  function goBack(): void {
    show("question", leftAt);
  }
  function stop(): void {
    isStopped = true;
    for (const node of [steps.node, ...Object.values(pages)]) {
      node.inert = true;
      for (const media of node.querySelectorAll<HTMLMediaElement>("audio, video")) {
        media.pause();
      }
    }
  }
  function finish(): void {
    if (session.now.isFinished) {
      return;
    }
    stop();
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
    pages.reveal = ending.node;
    page.append(ending.node);
    view = "reveal";
    page.dataset["view"] = view;
    draw();
    ending.node.focus({ preventScroll: true });
  }

  const actions = blindKeys(
    plan,
    {
      preferNumber,
      seeNoDifference: () => prefer({ says: "no-difference" }),
      write: asked.write,
      goOn,
      stepQuestion: (by) => goToQuestion(places.questionBeside(at.place, by)),
      stepOption,
      changeMoment,
      toggleCloser: () => (view === "closer" ? goBack() : show("closer")),
      goBack,
      showStart: () => show("start"),
      help: () => help.open(),
    },
    () => (isStopped ? "reveal" : view),
  );
  const help = keyHelp({ actions, comfort: screen.comfort });
  followLight(screen);
  screen.listen(actions);
  await screen.ready;
  screen.add(make("div", { class: "frame" }, page), help.node);
  show("start");
  if (opening.reveal) {
    showReveal(opening.reveal);
  }
  const newer = new EventSource(`/newer/${visit}`);
  newer.addEventListener("message", () => sending.end({ kind: "taken over" }));
}
