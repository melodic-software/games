import { button, isStill, make, type PartsScreen, say } from "@melodic-software/design-system";

import type { Answer, Outcome } from "./answer.ts";
import { askResult } from "./api-client.ts";
import { openStrip } from "./header.ts";
import { explainsKeys } from "./hint-visibility.ts";
import { openGuide } from "./key-hints.ts";
import type { Command } from "./keyboard-shortcuts.ts";
import type { Opening } from "./messages.ts";
import { openResult } from "./result.ts";
import { openStage } from "./stage.ts";
import { questionFor, word } from "./strings.ts";
import { openWinners } from "./winners.ts";

interface RankingSession {
  readonly current: () => number | undefined;
  readonly answerOf: (set: number) => Answer;
}

interface GivenView {
  readonly screen: PartsScreen;
  readonly sets: Opening["sets"];
  readonly session: RankingSession;
  readonly idsOf: (set: number) => string[];
  readonly outcomeFor: (set: number) => Outcome;
  readonly take: (command: Command, at?: number) => void;
  readonly settledSaving: () => Promise<void>;
}

export function openRankingView({
  screen,
  sets,
  session,
  idsOf,
  outcomeFor,
  take,
  settledSaving,
}: GivenView) {
  const stage = openStage(
    sets.map(({ pictures }) => pictures),
    (number) => take({ does: "press", number }),
  );
  const guide = openGuide(
    stage,
    sets.map(({ pictures }) => pictures.length),
    take,
  );
  const winners = openWinners(sets.length);
  const strip = openStrip(winners.node, take);
  const result = openResult(take);
  const trouble = make("p", { class: "trouble", role: "alert", hidden: true });
  const page = make(
    "div",
    { class: "ranking takes-hands" },
    strip.node,
    trouble,
    stage.node,
    result.node,
  );

  let settling = Promise.resolve();
  let guideWish: boolean | undefined;

  const setsToAsk = sets.map(({ pictures }, index) => ({
    pictures: pictures.length,
    wasOpen: outcomeFor(index).state === "begun",
  }));
  const hasGuide = (set: number): boolean => guideWish ?? explainsKeys(set, setsToAsk);
  const roomFor = (set: number) => guide.roomFor(set, hasGuide(set));

  function drawMarks(set: number, isChoosingFavorite: boolean): void {
    const answer = session.answerOf(set);
    stage.mark(set, answer, isChoosingFavorite);
    if (set === session.current()) {
      strip.ask(questionFor(idsOf(set).length, answer, isChoosingFavorite));
    }
  }

  function drawWinners(): void {
    winners.show(
      sets.map((_set, index) => outcomeFor(index)),
      session.current(),
    );
  }

  function settle(set: number): void {
    const cell = winners.cellOf(set);
    const { ending } = session.answerOf(set);
    if (cell && ending !== "skip" && !isStill(screen.host)) {
      stage.mark(set, { presses: outcomeFor(set).ranked, ending }, false);
      winners.land(set);
      settling = stage.settle(set, cell);
    }
  }

  function showView(set: number | undefined): void {
    const isComingBack = stage.node.hidden && set !== undefined;
    stage.node.hidden = set === undefined;
    result.node.hidden = set !== undefined;
    strip.showPlace(set, sets.length);
    if (isComingBack) {
      guide.measure();
    }
  }

  async function showResult(onSeen: () => void): Promise<void> {
    await Promise.all([settledSaving(), settling]);
    if (trouble.hidden && session.current() === undefined) {
      const reveal = await askResult();
      showView(undefined);
      result.show(reveal);
      document.title = word("title.result");
      strip.ask(document.title);
      onSeen();
    }
  }

  async function showSet(
    set: number,
    isChoosingFavorite: boolean,
    onSeen: () => void,
  ): Promise<void> {
    showView(set);
    document.title = word("title.ranking");
    guide.show(set, hasGuide(set));
    const seen = stage.show(set);
    stage.fitAll(roomFor);
    drawMarks(set, isChoosingFavorite);
    await seen;
    if (session.current() === set) {
      onSeen();
    }
  }

  return {
    page,
    isTroubleHidden: (): boolean => Boolean(trouble.hidden),
    showTrouble(problem: string): void {
      say(trouble, problem);
      trouble.hidden = problem === "";
    },
    drawMarks,
    drawWinners,
    settle,
    draw(isChoosingFavorite: boolean, onSeen: () => void): void {
      const set = session.current();
      drawWinners();
      void (set === undefined ? showResult(onSeen) : showSet(set, isChoosingFavorite, onSeen));
    },
    toggleGuide(set: number): void {
      guideWish = !hasGuide(set);
    },
    showFinished(isDone: boolean): void {
      document.title = word(isDone ? "end.finished" : "end.stopped");
      page.replaceWith(
        make(
          "main",
          { class: "message" },
          make("h1", { class: "title" }, document.title),
          make("p", {}, word(isDone ? "end.saved" : "end.savedBefore")),
          isDone
            ? winners.node
            : button({ words: word("end.tryAgain"), icon: "reset" }, () => location.reload(), "go"),
        ),
      );
    },
    hideResult(): void {
      result.node.hidden = true;
    },
    measureGuide(): void {
      guide.measure();
    },
    fitOnResize(): void {
      guide.measure();
      stage.fitAll(roomFor);
    },
  };
}
