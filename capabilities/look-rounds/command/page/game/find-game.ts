import type { GameState } from "../round/plan.ts";
import { word } from "../words/own.ts";
import { placesOf } from "./talk.ts";

const betweenLooksMilliseconds = 250;
const patienceMilliseconds = 10_000;

export const pause = (milliseconds: number): Promise<void> =>
  new Promise((done) => setTimeout(done, milliseconds));

async function canReach(address: string): Promise<boolean> {
  try {
    await fetch(address, { mode: "no-cors", cache: "no-store" });
    return true;
  } catch {
    return false;
  }
}
async function stateOfServer(): Promise<GameState> {
  try {
    return await (await fetch("/game")).json();
  } catch {
    return { isStarting: false, trouble: word("game.programEnded") };
  }
}

/**
 * The address at which the game answers. A place apart from the page is preferred. Waits for as long
 * as its server starts, and throws the reason when that did not work.
 */
export async function findGame(address: string): Promise<string> {
  const places = placesOf(address, location.href);
  const end = performance.now() + patienceMilliseconds;
  for (;;) {
    const { trouble, isStarting } = await stateOfServer();
    if (trouble !== undefined) {
      throw new Error(trouble);
    }
    for (const place of isStarting ? [] : places) {
      if (await canReach(place)) {
        return place;
      }
    }
    if (!isStarting && performance.now() > end) {
      throw new Error(word("game.noAnswer", { address }));
    }
    await pause(betweenLooksMilliseconds);
  }
}
