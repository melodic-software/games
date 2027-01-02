import { make, type PartsScreen } from "@melodic-software/design-system";

import { isSamePlace, optionIn, type Place } from "../core/answer.ts";
import type { openPlaces, Step } from "../core/navigation.ts";
import type { openAnswering } from "./answer/answer-actions.ts";
import { openPanel } from "./answer/panel.ts";
import type { AnswerSaving } from "./answer/save-answer.ts";
import type { openSession } from "./answer/session.ts";
import { openSpots, type PlaceOfSpot, type SeenAt } from "./answer/spots.ts";
import { openPlaying } from "./live-preview/playing.ts";
import { hangingOf } from "./media/image-layout.ts";
import { openWall } from "./media/image-viewer.ts";
import { openStrip, type View } from "./navigation/header.ts";
import { openOverview } from "./navigation/overview.ts";
import type { openWhereabouts } from "./navigation/whereabouts.ts";
import { openBeside } from "./options/beside.ts";
import { word } from "./strings.ts";
import { openResult } from "./summary/result.ts";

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
    clicked: ({ show: { file, name: shows }, point, seconds }) =>
      spots.begin({ ...at.place, file, shows, point, seconds }),
    moved: () => spots.moved(),
  });
  const panel = openPanel({
    choose: answering.choose,
    write: answering.write,
    keep: answering.keep,
    showMoment,
    next: goOn,
  });
  const spots = openSpots({ plan, session, edit: answering.edit, seenAt, goTo: wall.goTo });
  const overview = openOverview({ plan, go, goToQuestion, begin: goOn, seeGone });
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
  stage.addEventListener("scroll", spots.moved, { passive: true });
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
  );

  function seenAt(spot: PlaceOfSpot): SeenAt | undefined {
    const isHere = isSamePlace(spot, at.place) && stage.checkVisibility();
    const seen = isHere ? wall.placeOf(spot.file, spot.point) : undefined;
    const { left, right, top, bottom } = stage.getBoundingClientRect();
    const isInStage =
      seen && seen.x >= left && seen.x <= right && seen.y >= top && seen.y <= bottom;
    return isInStage ? seen : undefined;
  }
  function seeGone(): void {
    show("result");
    result.goToGone();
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
    panel.show({ question, option, own, moment, nextWords: wordsForNext() });
    wall.markNext(!(option.isToday || own?.verdict));
    spots.moved();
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
    spots.leave();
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
    dispose(): void {
      for (const part of [wall, strip, overview, beside, result]) {
        part.dispose();
      }
    },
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
