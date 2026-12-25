import { startServer } from "@melodic-software/capture-command/page-server.ts";

import type { Game } from "./generated/look-round.ts";
import type { GameState } from "./page/round/plan.ts";

export interface RunningGame {
  readonly address: string;
  readonly state: () => GameState;
}

const patienceMilliseconds = 120_000;

/** Starts the server of the game, if the round names a command. It ends with everything it started. */
export async function startGame(
  { address, serve, folder }: Game,
  cleanUp: AsyncDisposableStack,
): Promise<RunningGame> {
  if (serve === undefined) {
    return { address, state: () => ({ isStarting: false }) };
  }
  const server = await startServer(
    { url: address, serve, patienceMilliseconds, startsIn: folder },
    cleanUp,
  );
  let isStarting = true;
  void server.waitUntilReady().then(() => {
    isStarting = false;
  });
  return {
    address: server.url,
    state() {
      const trouble = isStarting ? undefined : server.describeProblem();
      return { isStarting, ...(trouble !== undefined && { trouble }) };
    },
  };
}
