import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { openPictureCopies } from "@melodic-software/picture-copies";

import { startGame } from "./game-server.ts";
import type { LookAnswer } from "./generated/look-answer.ts";
import type { LookRound } from "./generated/look-round.ts";
import type { News } from "./generated/news.ts";
import { keepAnswers } from "./keep-answers.ts";
import { openNews } from "./news.ts";
import { inNewWords } from "./older-round.ts";
import { answerTo } from "./page/answer/answer.ts";
import { planOf } from "./plan-round.ts";
import { serveRound } from "./serve-round.ts";

interface Given {
  readonly round: LookRound;
  readonly practice: boolean;
  readonly beginWith?: LookAnswer;
  readonly by: string;
  readonly port: number;
}
interface Doors {
  readonly tell: (news: News) => void;
}

function untilStopped(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  for (const word of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(word, () => resolve());
  }
  return promise;
}

function withFilesSeenFrom(folder: string, answer: LookAnswer): LookAnswer {
  const moved = structuredClone(answer);
  for (const { spots } of moved.questions.flatMap(({ options }) => options)) {
    for (const spot of spots) {
      spot.file = relative(folder, spot.file);
    }
  }
  return moved;
}

export async function run(given: Given, { tell }: Doors): Promise<News> {
  const { practice: isPractice, beginWith, by, port } = given;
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
  const passing = await mkdtemp(join(tmpdir(), "look-round-"));
  cleanUp.defer(() => rm(passing, { recursive: true, force: true }));
  const copies = openPictureCopies(join(passing, "pictures"));
  cleanUp.defer(copies.done);

  const folder = isPractice ? join(passing, "answers") : round.answers;
  const { plan, shows } = await planOf(round, { by, folder, isPractice, copies });
  const start = beginWith ? withFilesSeenFrom(folder, beginWith) : null;
  const news = openNews({ plan, file: join(folder, `${round.id}.json`), tell });
  const answers = keepAnswers({
    folder,
    round: round.id,
    ...(isPractice && { everyOpeningStartsWith: start }),
    opened: (answer) => news.begin(answerTo(plan, by, answer)),
    saved: news.hear,
  });
  const game = round.game && (await startGame(round.game, cleanUp));
  {
    await using server = await serveRound({ plan, shows, answers, copies, game, port });
    const kind = isPractice ? "Practice, the real answers are not touched" : plan.title;
    console.error(`Open ${server.address} (${kind}). Ctrl+C ends it.`);
    await stopped;
  }
  return news.close();
}
