import { Refusal } from "@melodic-software/local-web-server";

import { word } from "../browser/strings.ts";
import type { BlindOpening, BlindReceipt, FileNews } from "../core/blind-round.ts";
import { drawnAnew, fileMissing } from "../core/conflict-status.ts";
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
import { drawnFiles, hiddenPlan, revealOf } from "./blind-plan.ts";
import words from "./design-options.en.json" with { type: "json" };
import { watchFiles } from "./file-watch.ts";
import { newsOf } from "./page-news.ts";
import { type OpenedRound, type RoundGiven, showAddress } from "./plan-round.ts";

export async function openBlindRound(given: RoundGiven): Promise<OpenedRound> {
  const { plan, shows, folder, file, tell } = given;
  const draws = new Map<string, DrawnAnswer>();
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
  async function drawnFor(drawId: string): Promise<DrawnAnswer> {
    const drawn = draws.get(drawId);
    if (!drawn || drawn.fingerprint !== (await fingerprintFor(drawn))) {
      throw new Refusal(words.drawnAnew, drawnAnew);
    }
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
      const drawn = await drawnFor(drawId).catch(async (refusal: unknown) => {
        await answers.noteRefusedOnce({ drawId, sent: said });
        throw refusal;
      });
      const answer = fromPage(said, drawn);
      await answers.save({ visit, knows, answer });
      return { isSaved: true, ...revealIn(answer) };
    },
    newer: (visit) => newsOf((tell) => answers.whenNewer(visit, () => tell("newer"))),
    files: (drawId) =>
      newsOf<FileNews>((tell) =>
        watchFiles(
          shows.map(({ file }) => file),
          () => tell(drawId === "" || draws.has(drawId) ? "changed" : "drawn anew"),
        ),
      ),
    async showAt(rest) {
      const [drawId = "", index] = rest.split("/");
      const { comparisons = [] } = draws.get(drawId) ?? {};
      return drawnFiles({ plan, shows, comparisons })[Number(index)];
    },
    close: events.close,
  };
}
