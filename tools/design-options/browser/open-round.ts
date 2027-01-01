import { keyHelp, make, type PartsScreen } from "@melodic-software/design-system";

import { isSamePlace, type Place } from "../core/answer.ts";
import { openPlaces } from "../core/navigation.ts";
import { hasMoments, showsAt } from "../core/plan.ts";
import { openAnswering } from "./answer/answer-actions.ts";
import type { AnswerSaving } from "./answer/save-answer.ts";
import { openSession } from "./answer/session.ts";
import { settleDrafts } from "./answer/settle-drafts.ts";
import type { PlaceOfSpot } from "./answer/spots.ts";
import { keyTable, otherKeys } from "./keyboard-shortcuts.ts";
import { openWhereabouts } from "./navigation/whereabouts.ts";
import { openFinishing } from "./summary/finishing.ts";
import { openViews } from "./views.ts";

interface Given {
  readonly screen: PartsScreen;
  readonly saver: AnswerSaving;
  readonly trouble: HTMLElement;
}

/** The way through a round: where every key and click leads. */
export async function openRound({ screen, saver, trouble }: Given): Promise<void> {
  const { plan } = saver;
  const session = openSession(saver.start, saver.save);
  const places = openPlaces(plan, () => session.now);
  const at = openWhereabouts(places);
  const answering = openAnswering({ session, now: () => at.now, changed: () => views.draw() });
  const views = openViews({
    screen,
    saver,
    trouble,
    session,
    answering,
    places,
    at,
    moves: {
      go,
      goToSpot,
      goToQuestion,
      goOn,
      goBack,
      showNumber,
      showMoment,
      play,
      stopPlaying,
      finish: () => finishing.finish(),
      help: () => help.open(),
    },
  });
  const { wall, panel, spots, playing } = views;
  const frame = make("div", { class: "frame" }, views.page);
  const finishing = openFinishing({
    saver,
    session,
    page: views.page,
    hang: (ending) => frame.append(ending),
    viewNow: () => views.now,
    goOn: () => views.show(plan.questions.length > 1 ? "start" : "result"),
  });

  function go(place: Place): void {
    if (views.now !== "playing") {
      at.enter(place);
      views.show("answering");
      return;
    }
    const { option } = places.at(place);
    if (option.canBePlayed) {
      at.changeOption(place);
      playing.change(option);
      views.draw();
    }
  }
  function goToSpot({ file, seconds = 0, ...place }: PlaceOfSpot): void {
    const { option } = places.at(place);
    const show = option.shows.find((one) => one.file === file);
    const isHere = views.now === "answering" && !finishing.isShown && isSamePlace(place, at.place);
    if (!(isHere && show && showsAt(option, at.moment).includes(show))) {
      if (views.now === "playing") {
        playing.stop();
      }
      finishing.leave();
      at.enter(place);
      if (show?.moment !== undefined) {
        at.showMoment(show.moment);
      }
      views.show("answering");
    }
    wall.goTo(file, seconds);
  }
  function goToQuestion(question: string): void {
    if (views.now !== "playing") {
      at.enter(places.firstOf(question));
      views.show("beside");
    }
  }
  function showNumber(number: number): void {
    const { question } = at.now;
    const option = question.options[number - 1];
    if (option) {
      go({ question: question.id, option: option.id });
    }
  }
  function goOn(): void {
    if (views.now === "result") {
      finishing.finish();
      return;
    }
    const step = views.next;
    if (step.to === "option") {
      go(step.place);
    } else if (step.to === "question") {
      goToQuestion(step.question);
    } else if (step.to === "words") {
      panel.write();
    } else {
      views.show("result");
    }
  }
  function goBack(): void {
    if (views.now === "playing") {
      stopPlaying();
    } else {
      go(at.place);
    }
  }
  function undo(): void {
    const back = session.undo();
    if (back === undefined || isSamePlace(back, at.place)) {
      views.draw();
    } else {
      go(back);
    }
  }
  function showMoment(moment: string): void {
    at.showMoment(moment);
    views.show(views.now);
  }
  function changeMoment(): void {
    const next = at.nextMoment;
    if (next !== undefined) {
      showMoment(next);
    }
  }
  function play(): void {
    if (plan.game && at.now.option.canBePlayed) {
      views.show("playing");
      playing.begin(at.now, at.moment);
    }
  }
  function stopPlaying(): void {
    playing.stop();
    views.show("answering");
  }

  const actions = keyTable(
    plan,
    {
      showNumber,
      step: (by) => go(places.optionBeside(at.place, by)),
      stepQuestion: (by) => goToQuestion(places.questionBeside(at.place, by)),
      goOn,
      choose: answering.choose,
      write: panel.write,
      keep: panel.keep,
      undo,
      play,
      changeMoment,
      holdToday: wall.showToday,
      toggleCloser: wall.toggleCloser,
      showBeside: () => views.show("beside"),
      showStart: () => views.show("start"),
      showResult: () => views.show("result"),
      goBack,
      help: () => help.open(),
    },
    () => {
      const { now: view } = views;
      const { question, option } = at.now;
      return {
        isAnswering: view === "answering" && !finishing.isShown,
        isPlaying: view === "playing",
        isFinished: finishing.isShown,
        canUndo: session.canUndo,
        canPlay: option.canBePlayed,
        canGoBack: !finishing.isShown && view !== "answering" && view !== "start",
        hasMoments: question.moments.length > 0 && (view === "beside" || hasMoments(option)),
        hasToday: wall.hasToday,
        hasPictures: wall.hasPictures,
      };
    },
  );
  const help = keyHelp({ actions, comfort: screen.comfort, also: otherKeys(plan) });
  screen.listen(actions);
  await screen.ready;
  screen.add(frame, help.node);
  views.show("start");
  if (session.now.isFinished) {
    void finishing.endOnceSaved();
  }

  await settleDrafts({
    saver,
    session,
    hang: screen.add,
    take(edit) {
      session.choose(at.place, edit);
      finishing.leave();
      views.show(views.now);
    },
  });
  void spots.open();
  await playing.prepare();
}
