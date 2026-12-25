import { keyHelp, make, type PartsScreen } from "@melodic-software/screen-parts";

import { isSamePlace, optionIn, type Place, type Verdict } from "../answer/answer.ts";
import { askAboutDraft } from "../answer/ask-about-draft.ts";
import {
  dropSilentSpot,
  hasSilentSpot,
  inOption,
  removeSpot,
  turnMeaning,
  writeAtSpot,
} from "../answer/edits.ts";
import { openPanel } from "../answer/panel.ts";
import type { AnswerSaving } from "../answer/save-answer.ts";
import { lastSpotIn, openSession } from "../answer/session.ts";
import { takeDraft, unsavedIn } from "../answer/unsaved.ts";
import { openPlay } from "../game/play.ts";
import { openBeside } from "../options/beside.ts";
import { hangingOf } from "../pictures/hanging.ts";
import { copyAt } from "../pictures/piece.ts";
import { openSpots } from "../pictures/spots.ts";
import { type Clicked, openWall } from "../pictures/wall.ts";
import { endingOf } from "../result/ending.ts";
import { openResult } from "../result/result.ts";
import { word } from "../words/own.ts";
import { keyTable, otherKeys } from "./key-table.ts";
import { openOverview } from "./overview.ts";
import { openPlaces, type Step } from "./places.ts";
import { hasMoments, liveFaceOf, type PlacedOption } from "./plan.ts";
import { openStrip, type View } from "./strip.ts";

interface Given {
  readonly screen: PartsScreen;
  readonly saver: AnswerSaving;
  readonly trouble: HTMLElement;
}

/** The pages of a round, what is seen now, and what every key and click does there. */
export async function openRound({ screen, saver, trouble }: Given): Promise<void> {
  const { plan } = saver;
  const session = openSession(saver.start, saver.save);
  const places = openPlaces(plan, () => session.now);
  let place = places.begin;
  let moment: string | undefined;
  let view: View = "start";
  let ending: HTMLElement | undefined;
  let gettingReady: string | undefined;
  const now = (): PlacedOption => places.at(place);

  const wall = openWall({ screen, play, clicked: mark, moved: () => spots.lay() });
  const panel = openPanel({
    choose,
    write: (words) => session.write(inOption(place, (own) => Object.assign(own, { words }))),
    keep: (keep) => session.write(inOption(place, (own) => Object.assign(own, { keep }))),
    showMoment,
    next: goOn,
  });
  const spots = openSpots({
    wall,
    panel: panel.node,
    write: (id, words) => session.write(writeAtSpot(id, words)),
    mean(id, meaning) {
      session.choose(place, turnMeaning(id, meaning));
      draw();
    },
    remove(id) {
      session.choose(place, removeSpot(id));
      draw();
    },
    turned(id) {
      if (hasSilentSpot(session.now, id)) {
        session.write(dropSilentSpot(id));
      }
      draw();
    },
  });
  const overview = openOverview({ plan, go, goToQuestion, begin: goOn });
  const beside = openBeside({ go, showMoment, next: goOn });
  const result = openResult({
    plan,
    go,
    finish,
    write: (words) => session.write((answer) => Object.assign(answer, { words })),
  });
  const game =
    plan.game &&
    openPlay({
      game: plan.game,
      pressed: (key) => (key === "Escape" ? stopPlaying() : showNumber(Number(key))),
      escapeTaken: (isTaken) => strip.escape(isTaken),
      preparing(words) {
        gettingReady = words;
        showPreparing();
        overview.showPreparing(words);
        playing.classList.toggle("is-preparing", words !== undefined);
      },
    });
  const strip = openStrip({
    plan,
    go,
    goToQuestion,
    start: () => show("start"),
    help: () => help.open(),
    result: () => show("result"),
    back: goBack,
    press: (command) => game?.press(command),
    saving: saver.node,
  });
  const stage = make("main", { class: "stage" }, ...wall.cells, panel.node);
  stage.addEventListener("scroll", () => spots.lay(), { passive: true });
  const whereToLook = make("p", { class: "where-to-look" });
  const playing = make("div", { class: "playing" }, whereToLook, game?.node);
  const page = make(
    "div",
    { class: "round takes-hands" },
    strip.node,
    trouble,
    overview.node,
    beside.node,
    stage,
    playing,
    result.node,
    ...spots.nodes,
  );
  const frame = make("div", { class: "frame" }, page);

  function showPreparing(): void {
    panel.showPreparing(view === "answering" ? gettingReady : undefined);
  }
  function draw(): void {
    const { question, option } = now();
    const answer = session.now;
    const own = optionIn(answer, place);
    page.dataset["view"] = view;
    showPreparing();
    playing.inert = view !== "playing";
    strip.show({ question, option: option.id, answer, view });
    spots.show(view === "answering" ? (own?.spots ?? []) : []);
    panel.show({ question, option, own, moment, nextWords: wordsForNext() });
    wall.markNext(!(option.isToday || own?.verdict));
  }
  const pages: Readonly<Partial<Record<View, { show: () => void; node: HTMLElement }>>> = {
    start: { node: overview.node, show: () => overview.show(session.now) },
    beside: {
      node: beside.node,
      show() {
        const { question } = now();
        beside.show({ question, answer: session.now, moment, nextWords: wordsForNext() });
      },
    },
    result: { node: result.node, show: () => result.show(session.now) },
  };
  function showPictures(): void {
    const { question, option } = now();
    stage.dataset["pictures"] = String(hangingOf(question, option, moment).length);
    wall.show(question, option, moment);
  }
  function show(next: View): void {
    spots.turn(undefined);
    view = next;
    page.dataset["view"] = view;
    if (view === "answering") {
      showPictures();
    } else {
      wall.silence();
    }
    pages[view]?.show();
    draw();
    pages[view]?.node.focus({ preventScroll: true });
  }
  function enter(at: Place): void {
    if (at.question !== place.question || moment === undefined) {
      moment = places.at(at).question.moments[0]?.id;
    }
    place = at;
  }

  function go(at: Place): void {
    if (view !== "playing") {
      enter(at);
      show("answering");
      return;
    }
    const { option } = places.at(at);
    if (option.canBePlayed) {
      place = at;
      game?.change(option);
      notePlayed();
      draw();
    }
  }
  function goToQuestion(question: string): void {
    if (view !== "playing") {
      enter(places.firstOf(question));
      show("beside");
    }
  }
  function showNumber(number: number): void {
    const { question } = now();
    const option = question.options[number - 1];
    if (option) {
      go({ question: question.id, option: option.id });
    }
  }

  const stepNow = (): Step =>
    places.stepFrom(view === "start" || view === "beside" ? view : "answering", place);
  function wordsForNext(): string {
    const { to } = stepNow();
    if (view === "beside") {
      return word(to === "option" ? "next.oneByOne" : "next.goOn");
    }
    return word(to === "words" ? "next.option" : `next.${to}`);
  }
  function goOn(): void {
    if (view === "result") {
      finish();
      return;
    }
    const step = stepNow();
    if (step.to === "option") {
      go(step.place);
    } else if (step.to === "question") {
      goToQuestion(step.question);
    } else if (step.to === "words") {
      panel.write();
    } else {
      show("result");
    }
  }
  function goBack(): void {
    if (spots.isOpen) {
      spots.turn(undefined);
    } else if (view === "playing") {
      stopPlaying();
    } else {
      go(place);
    }
  }

  function choose(verdict: Verdict): void {
    if (now().option.isToday || optionIn(session.now, place)?.verdict === verdict) {
      return;
    }
    session.choose(
      place,
      inOption(place, (own) => Object.assign(own, { verdict })),
    );
    draw();
  }
  function undo(): void {
    const at = session.undo();
    if (at === undefined || isSamePlace(at, place)) {
      draw();
    } else {
      go(at);
    }
  }
  function showMoment(asked: string): void {
    moment = asked;
    show(view);
  }
  function changeMoment(): void {
    const { moments } = now().question;
    const at = moments.findIndex(({ id }) => id === moment);
    const next = moments[(at + 1) % moments.length];
    if (next) {
      showMoment(next.id);
    }
  }

  function mark({ show: seen, point, seconds }: Clicked): void {
    if (spots.isOpen) {
      spots.turn(undefined);
      return;
    }
    const id = lastSpotIn(session.now) + 1;
    const spot = {
      id,
      file: seen.file,
      shows: seen.name,
      point,
      ...(seconds !== undefined && { seconds }),
      means: null,
      words: "",
    };
    session.write(inOption(place, (own) => own.spots.push(spot)));
    draw();
    spots.turn(id);
  }

  function play(): void {
    const { question, option } = now();
    if (!game || !option.canBePlayed) {
      return;
    }
    const still = liveFaceOf(option, moment);
    whereToLook.textContent = question.whilePlaying ?? question.moment;
    whereToLook.hidden = whereToLook.textContent === "";
    show("playing");
    void game.begin(
      { question, option, moment },
      still && copyAt(still, innerWidth * devicePixelRatio),
    );
    notePlayed();
  }
  function notePlayed(): void {
    if (!optionIn(session.now, place)?.wasPlayed) {
      session.write(inOption(place, (own) => Object.assign(own, { wasPlayed: true })));
    }
  }
  function stopPlaying(): void {
    game?.stop();
    show("answering");
  }

  function finish(): void {
    session.write((answer) => Object.assign(answer, { isFinished: true }));
    void endOnceSaved();
  }
  async function endOnceSaved(): Promise<void> {
    const before = view;
    await saver.allSaved();
    if (session.now.isFinished && view === before && !ending) {
      showEnding();
    }
  }
  function showEnding(): void {
    ending = endingOf(plan, session.now, () => {
      leaveEnding();
      show(plan.questions.length > 1 ? "start" : "result");
    });
    page.hidden = true;
    frame.append(ending);
  }
  function leaveEnding(): void {
    ending?.remove();
    ending = undefined;
    page.hidden = false;
  }

  const actions = keyTable(
    plan,
    {
      showNumber,
      step: (by) => go(places.optionBeside(place, by)),
      stepQuestion: (by) => goToQuestion(places.questionBeside(place, by)),
      goOn,
      choose,
      write: panel.write,
      keep: panel.keep,
      undo,
      play,
      changeMoment,
      holdToday: wall.showToday,
      toggleCloser: wall.toggleCloser,
      showBeside: () => show("beside"),
      showStart: () => show("start"),
      showResult: () => show("result"),
      goBack,
      help: () => help.open(),
    },
    () => ({
      isAnswering: view === "answering" && !ending,
      isPlaying: view === "playing",
      isFinished: ending !== undefined,
      canUndo: session.canUndo,
      canPlay: now().option.canBePlayed,
      canGoBack: !ending && (spots.isOpen || (view !== "answering" && view !== "start")),
      hasMoments:
        now().question.moments.length > 0 && (view === "beside" || hasMoments(now().option)),
      hasToday: wall.hasToday,
      hasPictures: wall.hasPictures,
    }),
  );
  const help = keyHelp({ actions, comfort: screen.comfort, also: otherKeys(plan) });
  screen.listen(actions);
  await screen.ready;
  screen.add(frame, help.node);
  enter(place);
  show("start");
  if (session.now.isFinished) {
    void endOnceSaved();
  }

  for (const draft of saver.toAsk) {
    const isNews = unsavedIn(draft.answer, session.now).length > 0;
    const choice = isNews ? await askAboutDraft(draft, session.now, screen.add) : "drop";
    if (choice === "take") {
      session.choose(place, (answer) => Object.assign(answer, takeDraft(draft.answer, answer)));
      leaveEnding();
      show(view);
    }
    if (choice !== "later") {
      saver.settle(draft);
    }
  }
  await game?.prepare();
}
