import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { openPictureCopies } from "@melodic-software/image-resizing";
import { openInDefaultBrowser } from "@melodic-software/local-web-server";

import { answerTo } from "../core/answer.ts";
import type { DesignAnswer } from "../core/generated/design-answer.ts";
import type { DesignRound } from "../core/generated/design-round.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import { openEvents } from "../node/answer-events.ts";
import { keepAnswers } from "../node/answer-files.ts";
import { planOf } from "../node/plan-round.ts";
import { serveRound } from "../node/serve-round.ts";
import { startGame } from "../node/start-game.ts";
import { inNewWords } from "../node/upgrade-round.ts";

interface Given {
  readonly round: DesignRound;
  readonly practice: boolean;
  readonly beginWith?: DesignAnswer;
  readonly by: string;
  readonly port: number;
  /** False leaves the browser alone. */
  readonly openBrowser?: boolean;
}
interface Doors {
  readonly tell: (event: ToolEvent) => void;
}

function untilStopped(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  for (const word of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(word, () => resolve());
  }
  return promise;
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

export async function run(given: Given, { tell }: Doors): Promise<ToolEvent> {
  const { practice: isPractice, beginWith, by, port, openBrowser = true } = given;
  const round = inNewWords(given.round);
  if (beginWith && !isPractice) {
    throw Object.assign(
      new Error(
        "--begin-with is only for --practice. Real answers begin with what was really said.",
      ),
      { exitCode: 2 },
    );
  }
  const stopped = untilStopped();
  await using cleanUp = new AsyncDisposableStack();
  const passing = await mkdtemp(join(tmpdir(), "design-round-"));
  cleanUp.defer(() => rm(passing, { recursive: true, force: true }));
  const copies = openPictureCopies(join(passing, "pictures"));
  cleanUp.defer(copies.done);

  const folder = isPractice ? join(passing, "answers") : round.answers;
  const { plan, shows } = await planOf(round, { by, folder, isPractice, copies });
  const start = beginWith ? withFilesSeenFrom(folder, beginWith) : null;
  const events = openEvents({ plan, file: join(folder, `${round.id}.json`), tell });
  const answers = keepAnswers({
    folder,
    round: round.id,
    ...(isPractice && { everyOpeningStartsWith: start }),
    opened: (answer) => events.begin(answerTo(plan, by, answer)),
    saved: events.hear,
  });
  const game = round.game && (await startGame(round.game, cleanUp));
  {
    await using server = await serveRound({ plan, shows, answers, copies, game, port });
    const kind = isPractice ? "Practice, the real answers are not touched" : plan.title;
    console.error(`Open ${server.address} (${kind}). Ctrl+C ends it.`);
    await openInDefaultBrowser(server, console.error, openBrowser);
    await stopped;
  }
  return events.close();
}
