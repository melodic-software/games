import { Refusal } from "@melodic-software/local-web-server";

import { word } from "../browser/strings.ts";
import type { BlindOpening, BlindReceipt } from "../core/blind-round.ts";
import { fileMissing, takenOver } from "../core/conflict-status.ts";
import type { DesignAnswer } from "../core/generated/design-answer.ts";
import { keepAnswers } from "./answer-files.ts";
import { forPage, fromPage, isFromPage, refuseLateChoice } from "./blind-answers.ts";
import {
  type DrawnAnswer,
  isSettled,
  obstacleIn,
  openFingerprint,
  withDraw,
} from "./blind-draw.ts";
import { openBlindEvents } from "./blind-events.ts";
import { hiddenPlan, revealOf } from "./blind-plan.ts";
import { BlockedRound, refuseBlocked } from "./blocked-round.ts";
import words from "./design-options.en.json" with { type: "json" };
import { watchFiles } from "./file-watch.ts";
import { newsOf } from "./page-news.ts";
import { addressOf, type OpenedRound, type RoundGiven, type ShowFile } from "./plan-round.ts";

export async function openBlindRound(given: RoundGiven): Promise<OpenedRound> {
  const { plan, shows, folder, file, tell } = given;
  const draws = new Map<string, DrawnAnswer>();
  const drawnShows = new Map<string, ShowFile>();
  let newest: DrawnAnswer | undefined;
  const events = openBlindEvents({ plan, file, tell });
  const fingerprintNow = openFingerprint(plan, shows);

  async function fingerprintFor(answer: DesignAnswer | null): Promise<string> {
    if (answer && isSettled(plan, answer)) {
      return answer.fingerprint;
    }
    return fingerprintNow().catch(() => {
      throw new Refusal(word("blind.fileMissing"), fileMissing);
    });
  }
  async function prepared(before: DesignAnswer | null): Promise<DrawnAnswer> {
    const fingerprint = await fingerprintFor(before);
    const obstacle = before && !plan.isPractice && obstacleIn(fingerprint, before);
    if (obstacle) {
      throw new BlockedRound(given, obstacle);
    }
    return withDraw(plan, fingerprint, before);
  }
  function tellBlocked(error: unknown): never {
    if (error instanceof Refusal && error.status === fileMissing) {
      tellMissing();
    }
    return refuseBlocked(error, events.block);
  }
  function tellMissing(): void {
    if (!newest?.isFinished) {
      events.block(words.fileMissing.replace("{title}", plan.title).replace("{file}", file));
    }
  }
  function remember(answer: DesignAnswer | null): DrawnAnswer {
    const drawn = answer as DrawnAnswer;
    newest = drawn;
    draws.set(drawn.edition, drawn);
    for (const [address, show] of shows) {
      drawnShows.set(addressOf(drawn.edition, address), show);
    }
    return drawn;
  }
  async function drawnFor(edition: string): Promise<DrawnAnswer> {
    const drawn = draws.get(edition);
    if (!drawn || drawn.fingerprint !== (await fingerprintFor(drawn))) {
      throw new Refusal(words.otherOptions, takenOver);
    }
    return drawn;
  }
  const answers = keepAnswers({
    folder,
    round: plan.id,
    ...(plan.isPractice && { everyOpeningStartsWith: null }),
    prepared,
    checked: (answer) => refuseLateChoice(answer, draws.get(answer.edition ?? "")),
    saved: (answer) => events.hear(remember(answer)),
  });
  function begin(answer: DesignAnswer | null): DrawnAnswer {
    const drawn = remember(answer);
    events.begin(drawn);
    return drawn;
  }
  if (!plan.isPractice) {
    begin(await answers.prepare());
  }
  const revealIn = ({ isFinished, comparisons }: DrawnAnswer) =>
    isFinished && { reveal: revealOf(plan, comparisons) };

  return {
    isBlind: true,
    shows: drawnShows,
    notShown: tellMissing,
    async open(): Promise<BlindOpening> {
      const { visit, answer } = await answers.open().catch(tellBlocked);
      const drawn = begin(answer);
      return {
        isBlind: true,
        visit,
        edition: drawn.edition,
        plan: hiddenPlan(plan, drawn),
        answer: forPage(drawn),
        ...revealIn(drawn),
      };
    },
    async save(sent): Promise<BlindReceipt> {
      const { visit, round, edition, knows, answer: said } = Object(sent);
      if (!isFromPage(edition, said)) {
        throw new Refusal(words.noAnswer);
      }
      if (round !== plan.id) {
        throw new Refusal(words.anotherRound);
      }
      const drawn = await drawnFor(edition).catch(async (refusal: unknown) => {
        await answers.noteRefusedOnce({ edition, sent: said });
        await answers.prepare().catch(tellBlocked);
        throw refusal;
      });
      const answer = fromPage(said, drawn);
      await answers.save({ visit, knows, answer });
      return { isSaved: true, ...revealIn(answer) };
    },
    replaced(page) {
      const [round, edition = "", visit] = page.split("/");
      if (round !== plan.id) {
        return undefined;
      }
      return newsOf((tellPage) => {
        if (draws.has(edition)) {
          return answers.whenNewer(Number(visit), () => tellPage(words.openedElsewhere));
        }
        tellPage(words.otherOptions);
        return () => undefined;
      });
    },
    files: () =>
      newsOf((tellPage) =>
        watchFiles(
          [...shows.values()].map((show) => show.file),
          () => tellPage("changed"),
        ),
      ),
    close: events.close,
  };
}
