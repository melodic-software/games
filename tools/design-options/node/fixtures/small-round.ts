import { fileURLToPath } from "node:url";

import type { DesignRound, Option, Question } from "../../core/generated/design-round.ts";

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

const moments: Question["moments"] = [
  { id: "noon", name: "Noon" },
  { id: "dusk", name: "Dusk" },
];
const secretOption = (words: readonly [string, string, string, string, string], file: string) => {
  const [id, name, about, doubt, variant] = words;
  const isLive = file === "thundercloud" && ({ isLive: true } as const);
  const shows: Option["shows"] = [
    { name: `${name} drawn`, file: `pictures/${file}.png`, ...isLive },
  ];
  const aboutAt = { noon: `${about} At noon.` };
  return { id, name, about, aboutAt, doubt, variant: { look: variant }, shows, notes: { variant } };
};

export const blindRound = (more: object = {}): DesignRound => ({
  format: "design-round",
  version: 1,
  id: "blind-1",
  title: "Frog Hop, round 2",
  answers: "answers",
  isBlind: true,
  questions: [
    {
      id: "water",
      question: "Which water do you like more?",
      asks: "This?",
      moment: "Look beside the frog.",
      moments,
      options: [
        secretOption(
          ["zebrafish", "Quokka", "Velvet marmalade.", "Brontosaurus.", "kaleidoscope"],
          "thundercloud",
        ),
        secretOption(
          ["no-difference", "Walrus", "Crimson origami.", "Triceratops.", "periscope"],
          "gingerbread",
        ),
      ],
    },
    {
      id: "frog",
      question: "Which frog do you like more?",
      asks: "This?",
      moments,
      options: [
        secretOption(
          ["hedgehog", "Narwhal", "Silken pumpernickel.", "Stegosaurus.", "stethoscope"],
          "lighthouse",
        ),
        secretOption(
          ["armadillo", "Platypus", "Woolen ratatouille.", "Pterodactyl.", "gyroscope"],
          "buttercup",
        ),
      ],
    },
  ],
  ...more,
});

export const hiddenWords: readonly string[] = [
  ...["zebrafish", "Quokka", "Velvet marmalade", "Brontosaurus", "kaleidoscope", "thundercloud"],
  ...["Walrus", "Crimson origami", "Triceratops", "periscope", "gingerbread"],
  ...["hedgehog", "Narwhal", "Silken pumpernickel", "Stegosaurus", "stethoscope", "lighthouse"],
  ...["armadillo", "Platypus", "Woolen ratatouille", "Pterodactyl", "gyroscope", "buttercup"],
];

export function manyOptions(more: object = {}): DesignRound {
  const files = ["today", "ripples", "glints", "orange", "spotted"];
  const secret = ["thundercloud", "gingerbread", "lighthouse", "buttercup"];
  const options = [...files, ...secret].map((file) => ({
    id: file,
    name: file,
    about: file,
    shows: [show(file)],
  }));
  const question = { id: "water", question: "Which water?", asks: "This?", options };
  return blindRound({ questions: [question], ...more });
}

const withShows = (option: Option, shows: readonly object[]): Option =>
  ({ ...option, shows }) as unknown as Option;

/** Three options with two pictures each, then three that change with the moment, then two sounds. */
export function variedRound(): DesignRound {
  const picture = (file: string, name: string, moment?: string) => ({
    name,
    file: `pictures/${file}`,
    moment,
  });
  const option = (id: string, name: string) =>
    secretOption([id, name, `About ${name}.`, `${name} may be too much.`, id], "today");
  const files = ["thundercloud", "gingerbread", "lighthouse"];
  const ids = [
    ["zebrafish", "Quokka"],
    ["hedgehog", "Walrus"],
    ["armadillo", "Platypus"],
  ] as const;
  const optionsWith = (showsOf: (file: string) => readonly object[]) =>
    ids.map(([id, name], index) => withShows(option(id, name), showsOf(files[index] ?? "")));
  const [water] = blindRound().questions;
  return blindRound({
    questions: [
      {
        ...water,
        moments: undefined,
        options: optionsWith((file) => [
          picture(`${file}.png`, "Near"),
          picture("buttercup.png", "Far"),
        ]).map(({ aboutAt: _none, ...one }) => one),
      },
      {
        ...water,
        id: "sky",
        question: "Which sky do you like more?",
        options: optionsWith((file) => [
          picture(`${file}.png`, "Sky", "noon"),
          picture("today.png", "Sky", "dusk"),
        ]),
      },
      {
        id: "call",
        question: "Which call do you like more?",
        asks: "This?",
        options: [
          withShows({ ...option("owl", "Owl"), aboutAt: undefined } as never, [
            picture("marimba.wav", "Call"),
          ]),
          withShows({ ...option("loon", "Loon"), aboutAt: undefined } as never, [
            picture("didgeridoo.wav", "Call"),
          ]),
        ],
      },
    ],
  });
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
