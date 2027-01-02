import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openPictureCopies } from "@melodic-software/image-resizing";
import { openInDefaultBrowser } from "@melodic-software/local-web-server";

import type { DesignAnswer } from "../core/generated/design-answer.ts";
import type { DesignRound } from "../core/generated/design-round.ts";
import type { ToolEvent } from "../core/generated/tool-event.ts";
import { openBlindRound } from "../node/blind-round.ts";
import { openNamedRound } from "../node/named-round.ts";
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

const refusal = (words: string): Error => Object.assign(new Error(words), { exitCode: 2 });

export async function run(given: Given, { tell }: Doors): Promise<ToolEvent> {
  const { practice: isPractice, beginWith, by, port, openBrowser = true } = given;
  const round = inNewWords(given.round);
  if (beginWith && !isPractice) {
    throw refusal(
      "--begin-with is only for --practice. Real answers begin with what was really said.",
    );
  }
  if (beginWith && round.isBlind) {
    throw refusal("--begin-with is not for a blind round. Its order is drawn anew for practice.");
  }
  const stopped = untilStopped();
  await using cleanUp = new AsyncDisposableStack();
  const passing = await mkdtemp(join(tmpdir(), "design-round-"));
  cleanUp.defer(() => rm(passing, { recursive: true, force: true }));
  const copies = openPictureCopies(join(passing, "pictures"));
  cleanUp.defer(copies.done);

  const folder = isPractice ? join(passing, "answers") : round.answers;
  const { plan, edition, shows } = await planOf(round, { by, folder, isPractice, copies });
  const game = round.game && (await startGame(round.game, cleanUp));
  const parts = { plan, edition, shows, folder, file: join(folder, `${round.id}.json`), tell };
  const opened = round.isBlind
    ? await openBlindRound(parts)
    : await openNamedRound({ ...parts, game, beginWith });
  const hasPages = [...shows.values()].some(({ kind }) => kind === "page");
  {
    await using server = await serveRound({ round: opened, hasPages, copies, game, port });
    const kind = isPractice ? "Practice, the real answers are not touched" : plan.title;
    console.error(`Open ${server.address} (${kind}). Ctrl+C ends it.`);
    using _opening = openInDefaultBrowser(server, console.error, openBrowser);
    await stopped;
  }
  return opened.close();
}
