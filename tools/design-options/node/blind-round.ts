import { Refusal } from "@melodic-software/local-web-server";

import type { DesignAnswer } from "../core/answer.ts";
import type { BlindOpening, BlindReceipt } from "../core/blind-round.ts";
import { takenOver } from "../core/conflict-status.ts";
import { keepAnswers } from "./answer-files.ts";
import { forPage, fromPage, refuseLateChoice } from "./blind-answers.ts";
import { obstacleIn, withDraw } from "./blind-draw.ts";
import { openBlindEvents } from "./blind-events.ts";
import { drawnFiles, hiddenPlan, revealOf } from "./blind-plan.ts";
import words from "./design-options.en.json" with { type: "json" };
import { type OpenedRound, type RoundGiven, showAddress } from "./plan-round.ts";

export async function openBlindRound(given: RoundGiven): Promise<OpenedRound> {
  const { plan, shows, folder, file, tell } = given;
  const drawnFor = new Map<number, DesignAnswer>();
  const events = openBlindEvents({ plan, file, tell });
  const answers = keepAnswers({
    folder,
    round: plan.id,
    ...(plan.isPractice && { everyOpeningStartsWith: null }),
    prepared: (before) => withDraw(plan, before),
    checked: refuseLateChoice,
    saved: events.hear,
  });
  const before = plan.isPractice ? null : await answers.now();
  const obstacle = before && obstacleIn(plan, before);
  if (obstacle) {
    const all = `This round cannot be shown. ${obstacle} Give the round another id. The answer: ${file}`;
    throw Object.assign(new Error(all), { exitCode: 2 });
  }

  const answerAt = async (visit: number): Promise<DesignAnswer | null> =>
    drawnFor.get(visit) ?? (plan.isPractice ? null : answers.now());
  const revealIn = ({ isFinished, comparisons = [] }: DesignAnswer) =>
    isFinished && { reveal: revealOf({ plan, comparisons }) };

  return {
    async open(): Promise<BlindOpening> {
      const { visit, answer } = await answers.open();
      const drawn = withDraw(plan, answer);
      const { comparisons = [] } = drawn;
      drawnFor.set(visit, drawn);
      events.begin(drawn);
      const addressOf = (index: number): string => showAddress(`${visit}/${index}`);
      return {
        isBlind: true,
        visit,
        plan: hiddenPlan({ plan, shows, comparisons }, addressOf),
        answer: forPage(drawn),
        ...revealIn(drawn),
      };
    },
    async save(sent): Promise<BlindReceipt> {
      const { visit, knows, answer: said } = Object(sent);
      const drawn = await answerAt(visit);
      if (!drawn) {
        throw new Refusal(words.openedElsewhere, takenOver);
      }
      const answer = fromPage(said, drawn);
      await answers.save({ visit, knows, answer });
      return { isSaved: true, ...revealIn(answer) };
    },
    async showAt(rest) {
      const [visit, index] = rest.split("/").map(Number);
      const drawn = await answerAt(visit ?? 0);
      return drawnFiles({ plan, shows, comparisons: drawn?.comparisons ?? [] })[index ?? -1];
    },
    close: events.close,
  };
}
