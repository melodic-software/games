import { Refusal } from "@melodic-software/local-web-server";

import type { BlindOpening, BlindReceipt } from "../core/blind-round.ts";
import { drawnAnew } from "../core/conflict-status.ts";
import type { DesignAnswer } from "../core/generated/design-answer.ts";
import { keepAnswers } from "./answer-files.ts";
import { forPage, fromPage, isFromPage, refuseLateChoice } from "./blind-answers.ts";
import { type DrawnAnswer, fingerprintOf, obstacleIn, withDraw } from "./blind-draw.ts";
import { openBlindEvents } from "./blind-events.ts";
import { drawnFiles, hiddenPlan, revealOf } from "./blind-plan.ts";
import words from "./design-options.en.json" with { type: "json" };
import { type OpenedRound, type RoundGiven, showAddress } from "./plan-round.ts";

export async function openBlindRound(given: RoundGiven): Promise<OpenedRound> {
  const { plan, shows, folder, file, tell } = given;
  const draws = new Map<string, DrawnAnswer>();
  const events = openBlindEvents({ plan, file, tell });

  async function prepared(before: DesignAnswer | null): Promise<DrawnAnswer> {
    const fingerprint = await fingerprintOf(plan, shows);
    const obstacle = before && obstacleIn(fingerprint, before);
    if (obstacle) {
      const all = `This round cannot be shown. ${obstacle} Give the round another id. The answer: ${file}`;
      throw Object.assign(new Refusal(all), { exitCode: 2 });
    }
    return withDraw(plan, fingerprint, before);
  }
  function remember(answer: DesignAnswer | null): DrawnAnswer {
    const drawn = answer as DrawnAnswer;
    draws.set(drawn.drawId, drawn);
    return drawn;
  }
  const answers = keepAnswers({
    folder,
    round: plan.id,
    ...(plan.isPractice && { everyOpeningStartsWith: null }),
    prepared,
    checked: (answer) => refuseLateChoice(answer, draws.get(answer.drawId ?? "")),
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
    async open(): Promise<BlindOpening> {
      const { visit, answer } = await answers.open();
      const drawn = begin(answer);
      const { drawId, comparisons } = drawn;
      const addressOf = (index: number): string => showAddress(`${drawId}/${index}`);
      return {
        isBlind: true,
        visit,
        drawId,
        plan: hiddenPlan(plan, comparisons, addressOf),
        answer: forPage(drawn),
        ...revealIn(drawn),
      };
    },
    async save(sent): Promise<BlindReceipt> {
      const { visit, round, drawId, knows, answer: said } = Object(sent);
      if (!isFromPage(drawId, said)) {
        throw new Refusal(words.noAnswer);
      }
      if (round !== plan.id) {
        throw new Refusal(words.anotherRound);
      }
      const drawn = draws.get(drawId);
      if (drawn?.fingerprint !== (await fingerprintOf(plan, shows))) {
        await answers.noteRefused({ drawId, sent: said });
        throw new Refusal(words.drawnAnew, drawnAnew);
      }
      const answer = fromPage(said, drawn);
      await answers.save({ visit, knows, answer });
      return { isSaved: true, ...revealIn(answer) };
    },
    async showAt(rest) {
      const [drawId = "", index] = rest.split("/");
      const { comparisons = [] } = draws.get(drawId) ?? {};
      return drawnFiles({ plan, shows, comparisons })[Number(index)];
    },
    close: events.close,
  };
}
