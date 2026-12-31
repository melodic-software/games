import { bestOf, isFinished, type Round } from "./session.ts";

const honorMilliseconds = 1300;

export function openHonor(rounds: readonly Round[], over: () => void) {
  const keyOf = (round: Round): string => `${round.name} ${bestOf(round)?.letter}`;
  const honored = new Set(rounds.filter(isFinished).map(keyOf));
  let running: ReturnType<typeof setTimeout> | undefined;
  function end(): void {
    clearTimeout(running);
    running = undefined;
  }
  return {
    end,
    isOn: (): boolean => running !== undefined,
    begin(round: Round): void {
      end();
      if (!honored.has(keyOf(round))) {
        honored.add(keyOf(round));
        running = setTimeout(() => {
          end();
          over();
        }, honorMilliseconds);
      }
    },
  };
}
