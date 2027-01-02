import { fileURLToPath } from "node:url";

import type { DesignRound } from "../../core/generated/design-round.ts";

const show = (file: string) => ({ name: "Drawn", file: `pictures/${file}.png` });

/**
 * Two questions about a game with a frog. The first can also be played. A test may give anything
 * that a round file could have, also what is wrong.
 */
export const smallRound = (more: object = {}): DesignRound => ({
  format: "design-round",
  version: 1,
  id: "frog-1",
  title: "Frog Hop, round 1",
  answers: "answers",
  before: ["The drawings show the goal."],
  questions: [
    {
      id: "water",
      question: "What does the water look like?",
      asks: "Should the water look like this?",
      moment: "Look at the water beside the frog.",
      startsAt: "rapids",
      options: [
        {
          id: "today",
          name: "Without this change",
          about: "Flat blue.",
          isToday: true,
          variant: { water: "flat" },
          shows: [show("today")],
        },
        {
          id: "ripples",
          name: "Ripples",
          about: "Pale rings run out from every leaf.",
          doubt: "Many rings can hide the frog.",
          variant: { water: "ripples" },
          shows: [show("ripples")],
        },
        {
          id: "glints",
          name: "Glints",
          about: "It glitters.",
          variant: { water: "glints" },
          shows: [show("glints")],
        },
      ],
    },
    {
      id: "frog",
      question: "Which frog?",
      asks: "Should the frog look like this?",
      options: [
        { id: "orange", name: "Orange", about: "Seen from afar.", shows: [show("orange")] },
        { id: "spotted", name: "Spotted", about: "Dark spots.", shows: [show("spotted")] },
      ],
    },
  ],
  ...more,
});

/** The small round after its file was changed: its first question now has these options only. */
export function changedRound(...ids: readonly string[]): DesignRound {
  const [water, ...others] = smallRound().questions;
  const options = ids.map(
    (id) => water.options.find((one) => one.id === id) ?? { ...water.options[1], id, name: id },
  );
  return smallRound({ questions: [{ ...water, options }, ...others] });
}

export const gameProgram = fileURLToPath(new URL("./small-game.ts", import.meta.url));

export const withGame = {
  game: {
    name: "Frog Hop",
    address: "http://localhost:{port}/",
    serve: `"${process.execPath}" "${gameProgram}" {port}`,
    keys: [{ shown: "A D", does: "Lean to the left and right" }],
    commands: [{ id: "restart", words: "Start again", key: "B" }],
  },
} satisfies Partial<DesignRound>;

/** So many questions in one round. */
export function longRound(count: number): DesignRound {
  const { questions, ...round } = smallRound();
  const [, frog] = questions;
  return {
    ...round,
    questions: Array.from({ length: count }, (_, index) => ({
      ...frog,
      id: `frog-${index + 1}`,
      question: `Which frog lives in pool ${index + 1}?`,
    })),
  } as DesignRound;
}
