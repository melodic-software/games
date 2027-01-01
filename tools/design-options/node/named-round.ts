import { relative } from "node:path";

import { answerTo, type DesignAnswer } from "../core/answer.ts";
import type { Opening, Plan } from "../core/plan.ts";
import { openEvents } from "./answer-events.ts";
import { keepAnswers } from "./answer-files.ts";
import type { OpenedRound, RoundGiven } from "./plan-round.ts";
import type { RunningGame } from "./start-game.ts";

interface Given extends RoundGiven {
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
  const { plan, shows, folder, file, tell, game, beginWith } = given;
  const itsPlan: Plan =
    plan.game && game ? { ...plan, game: { ...plan.game, address: game.address } } : plan;
  const start = beginWith ? withFilesSeenFrom(folder, beginWith) : null;
  const events = openEvents({ plan, file, tell });
  const begin = (answer: DesignAnswer | null): void =>
    events.begin(answerTo(plan, plan.by, answer));
  const answers = keepAnswers({
    folder,
    round: plan.id,
    ...(plan.isPractice && { everyOpeningStartsWith: start }),
    opened: begin,
    saved: events.hear,
  });
  const before = plan.isPractice ? null : await answers.now().catch(() => null);
  if (before) {
    begin(before);
  }
  return {
    isBlind: false,
    open: async (): Promise<Opening> => ({ ...(await answers.open()), plan: itsPlan }),
    async save(sent) {
      await answers.save(sent);
      return { isSaved: true };
    },
    showAt: async (rest) => shows[Number(rest)],
    close: events.close,
  };
}
