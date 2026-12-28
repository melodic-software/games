import type { DesignRound, Game } from "../core/generated/design-round.ts";

const plainWord = /^[\w@%+=:,./{}-]+$/;
const quoted = (word: string): string =>
  plainWord.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;

function withServe({ start, ...game }: Game): Game {
  if (start === undefined || game.serve !== undefined) {
    return game;
  }
  return {
    ...game,
    serve: start.run.map(quoted).join(" "),
    ...(start.folder !== undefined && { folder: start.folder }),
  };
}

/** An older round, whose game says start, as a round of today. */
export const inNewWords = ({ game, ...round }: DesignRound): DesignRound =>
  game ? { ...round, game: withServe(game) } : round;
