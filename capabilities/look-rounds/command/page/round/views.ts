import { make, type PartsScreen } from "@melodic-software/screen-parts";

import { optionIn, type Place } from "../answer/answer.ts";
import type { openAnswering } from "../answer/answering.ts";
import { openPanel } from "../answer/panel.ts";
import type { AnswerSaving } from "../answer/save-answer.ts";
import type { openSession } from "../answer/session.ts";
import { openPlaying } from "../game/playing.ts";
import { openBeside } from "../options/beside.ts";
import { hangingOf } from "../pictures/hanging.ts";
import { openSpots } from "../pictures/spots.ts";
import { type Clicked, openWall } from "../pictures/wall.ts";
import { openResult } from "../result/result.ts";
import { word } from "../words/own.ts";
import { openOverview } from "./overview.ts";
import type { openPlaces, Step } from "./places.ts";
import { openStrip, type View } from "./strip.ts";
import type { openWhereabouts } from "./whereabouts.ts";

interface Moves {
  readonly go: (place: Place) => void;
  readonly goToQuestion: (question: string) => void;
  readonly goOn: () => void;
  readonly goBack: () => void;
  readonly showNumber: (number: number) => void;
  readonly showMoment: (moment: string) => void;
  readonly play: () => void;
  readonly stopPlaying: () => void;
  readonly finish: () => void;
  readonly help: () => void;
}
interface Given {
  readonly screen: PartsScreen;
  readonly saver: Pick<AnswerSaving, "plan" | "node">;
  readonly trouble: HTMLElement;
  readonly session: ReturnType<typeof openSession>;
  readonly answering: ReturnType<typeof openAnswering>;
  readonly places: ReturnType<typeof openPlaces>;
  readonly at: ReturnType<typeof openWhereabouts>;
  readonly moves: Moves;
}

/** The pages of a round. One of them is seen, and it says what stands in the answer now. */
export function openViews(given: Given) {
  const { saver, session, answering, places, at, moves } = given;
  const { plan } = saver;
  const { go, goToQuestion, goOn, showMoment } = moves;
  let view: View = "start";
  let gettingReady: string | undefined;

  const wall = openWall({
    screen: given.screen,
    play: moves.play,
    clicked: mark,
    moved: () => spots.lay(),
  });
  const panel = openPanel({
    choose: answering.choose,
    write: answering.write,
    keep: answering.keep,
    showMoment,
    next: goOn,
  });
  const spots = openSpots({
    wall,
    panel: panel.node,
    write: answering.writeAtSpot,
    mean: answering.meanAtSpot,
    remove: answering.removeSpot,
    turned: answering.leaveSpot,
  });
  const overview = openOverview({ plan, go, goToQuestion, begin: goOn });
  const beside = openBeside({ go, showMoment, next: goOn });
  const result = openResult({
    plan,
    go,
    finish: moves.finish,
    write: (words) => session.write((answer) => Object.assign(answer, { words })),
  });
  const playing = openPlaying({
    plan,
    pressed: (key) => (key === "Escape" ? moves.stopPlaying() : moves.showNumber(Number(key))),
    escapeTaken: (isTaken) => strip.escape(isTaken),
    played: answering.notePlayed,
    preparing(words) {
      gettingReady = words;
      showPreparing();
      overview.showPreparing(words);
    },
  });
  const strip = openStrip({
    plan,
    go,
    goToQuestion,
    start: () => show("start"),
    help: moves.help,
    result: () => show("result"),
    back: moves.goBack,
    press: playing.press,
    saving: saver.node,
  });
  const stage = make("main", { class: "stage" }, ...wall.cells, panel.node);
  stage.addEventListener("scroll", () => spots.lay(), { passive: true });
  const page = make(
    "div",
    { class: "round takes-hands" },
    strip.node,
    given.trouble,
    overview.node,
    beside.node,
    stage,
    playing.node,
    result.node,
    ...spots.nodes,
  );

  function mark({ show: seen, point, seconds }: Clicked): void {
    if (spots.isOpen) {
      spots.turn(undefined);
    } else {
      spots.turn(answering.mark({ file: seen.file, shows: seen.name, point, seconds }));
    }
  }
  const stepNow = (): Step =>
    places.stepFrom(view === "start" || view === "beside" ? view : "answering", at.place);
  function wordsForNext(): string {
    const { to } = stepNow();
    if (view === "beside") {
      return word(to === "option" ? "next.oneByOne" : "next.goOn");
    }
    return word(to === "words" ? "next.option" : `next.${to}`);
  }

  function showPreparing(): void {
    panel.showPreparing(view === "answering" ? gettingReady : undefined);
  }
  function draw(): void {
    const { question, option } = at.now;
    const { moment } = at;
    const answer = session.now;
    const own = optionIn(answer, at.place);
    page.dataset["view"] = view;
    showPreparing();
    playing.node.inert = view !== "playing";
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
        const { question } = at.now;
        const { moment } = at;
        beside.show({ question, answer: session.now, moment, nextWords: wordsForNext() });
      },
    },
    result: { node: result.node, show: () => result.show(session.now) },
  };
  function showPictures(): void {
    const { question, option } = at.now;
    stage.dataset["pictures"] = String(hangingOf(question, option, at.moment).length);
    wall.show(question, option, at.moment);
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

  return {
    page,
    get now(): View {
      return view;
    },
    get next(): Step {
      return stepNow();
    },
    show,
    draw,
    wall,
    panel,
    spots,
    playing,
  };
}
