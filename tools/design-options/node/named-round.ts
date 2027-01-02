import { relative } from "node:path";

import { answerTo, type DesignAnswer } from "../core/answer.ts";
import type { Opening, Plan } from "../core/plan.ts";
import { openEvents } from "./answer-events.ts";
import { keepAnswers } from "./answer-files.ts";
import { BlockedRound, refuseBlocked } from "./blocked-round.ts";
import type { OpenedRound, RoundGiven } from "./plan-round.ts";
import type { RunningGame } from "./start-game.ts";

interface Given extends RoundGiven {
  readonly edition: string;
  readonly game: RunningGame | undefined;
  readonly beginWith: DesignAnswer | undefined;
}

function withFilesSeenFrom(folder: string, answer: DesignAnswer): DesignAnswer {
  const moved = structuredClone(answer);
  for (const { spots } of moved.questions.flatMap(({ options }) => options)) {
    for (const spot of spots) {
      spot.file = relative(folder, spot.file);
    }
  }
  return moved;
}

export async function openNamedRound(given: Given): Promise<OpenedRound> {
  const { plan, edition, shows, folder, file, tell, game, beginWith } = given;
  const itsPlan: Plan =
    plan.game && game ? { ...plan, game: { ...plan.game, address: game.address } } : plan;
  const start = beginWith ? withFilesSeenFrom(folder, beginWith) : null;
  const events = openEvents({ plan, file, tell });
  const begin = (answer: DesignAnswer | null): void =>
    events.begin(answerTo(plan, plan.by, answer));
  function refuseBlind(before: DesignAnswer | null): void {
    if (before?.comparisons) {
      throw new BlockedRound(given, {
        reason: "it was begun blind and cannot be opened with names",
      });
    }
  }
  const tellBlocked = (error: unknown): never => refuseBlocked(error, events.block);
  const answers = keepAnswers({
    folder,
    round: plan.id,
    edition,
    ...(plan.isPractice && { everyOpeningStartsWith: start }),
    refuseFound: refuseBlind,
    opened: begin,
    saved: events.hear,
  });
  const before = plan.isPractice ? null : await answers.now().catch(() => null);
  refuseBlind(before);
  if (before) {
    begin(before);
  }
  return {
    isBlind: false,
    shows,
    open: async (): Promise<Opening> => ({
      ...(await answers.open().catch(tellBlocked)),
      edition,
      plan: itsPlan,
    }),
    async save(sent) {
      await answers.save(sent).catch(tellBlocked);
      return { isSaved: true };
    },
    close: events.close,
  };
}
