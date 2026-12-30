import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";

import { addTool, commit, merge, put, tryChecks } from "../try-checks.ts";

const experiment = {
  question: "Is it fun?",
  measure: "Second runs",
  stopRule: "One hour",
};
const ending = {
  kind: "thrown away",
  verdict: "no",
  lesson: "Too slow",
  lastCommit: "0123abc",
};
const kites = {
  title: "Kites",
  summary: "Fly",
  engine: "none",
  start: ["node", "fly.ts"],
  places: [{ kind: "browser" }],
  mayBeSold: false,
};
const { accepts, refuses, elsewhere } = tryChecks((root) => {
  put(root, "games/kites/game.json", kites);
  put(root, "games/kites/fly.ts", "export const isFlying = true;\n");
  put(root, "games/kites/package.json", { name: "@melodic-software/kites" });
  put(root, "games/lamps/game.json", {
    ...kites,
    title: "Lamps",
    summary: "Shine",
  });
  put(root, "experiments/boats/experiment.json", experiment);
  put(root, "experiments/boats/float.ts", "export const isAfloat = true;\n");
  put(root, "experiments/boats/package.json", {
    name: "@melodic-software/boats",
  });
  addTool(root, "counting");
});

accepts("a repository with two games, an experiment and a library is good", () => {});

refuses("a game with no game.json", /games\/new\/ has no game\.json/, (root) =>
  put(root, "games/new/main.ts", ""),
);
refuses(
  "a game made with an engine",
  /games\/kites\/project\.godot looks like a project of a game engine/,
  (root) => put(root, "games/kites/project.godot", "config_version=5\n"),
);
accepts(
  "a game made with an engine, in a private repository, now and in an older commit",
  (root) => {
    put(root, "games/kites/project.godot", "config_version=4\n");
    commit(root);
    put(root, "games/kites/project.godot", "config_version=5\n");
    commit(root);
  },
  elsewhere,
);
refuses(
  "a game that was made with an engine in an older commit",
  /project\.godot in commit \w{8} looks like a project of a game engine/,
  (root) => {
    put(root, "games/kites/project.godot", "config_version=5\n");
    commit(root);
    rmSync(join(root, "games/kites/project.godot"));
    commit(root);
  },
);
refuses("a loose file between games", /games\/notes\.txt belongs to no folder/, (root) =>
  put(root, "games/notes.txt", ""),
);
refuses("a game with a name that hides two ideas", /rock-and-roll has "and" in its name/, (root) =>
  cpSync(join(root, "games/kites"), join(root, "games/rock-and-roll"), {
    recursive: true,
  }),
);
accepts("names inside a game, which are its own business", (root) => {
  put(
    root,
    "games/lamps/keep.ts",
    `export function ${["load", "Or", "Save"].join("")}(): void {}\n`,
  );
  put(root, "games/lamps/words/salt-and-pepper.txt", "Hello\n");
});
refuses(
  "a game.json hidden outside games/",
  /docs\/demo\/games\/demo\/game\.json is part/,
  (root) => put(root, "docs/demo/games/demo/game.json", { mayBeSold: true }),
);
refuses("a kind of place that does not exist", /must be one of: browser, download, store/, (root) =>
  merge(root, "games/kites/game.json", { places: [{ kind: "steam" }] }),
);

refuses(
  "a game that depends on another game",
  /asks for @melodic-software\/boats, which is no tool, but the game in experiments\/boats/,
  (root) =>
    merge(root, "games/kites/package.json", {
      dependencies: { "@melodic-software/boats": "*" },
    }),
);
refuses("a game that names the folder of another game", /uses games\/lamps/, (root) =>
  put(root, "games/kites/wind.ts", 'const from = "/games/lamps/art/light.svg";'),
);
const tool = "libraries/counting";
refuses(
  "a tool that knows one game",
  /index\.ts:1 is shared, but knows one game: games\/kites/,
  (root) => put(root, `${tool}/core/index.ts`, 'export const isWindy = game === "kites";\n'),
);

const record = "experiments/boats/experiment.json";
refuses(
  "an ending nobody knows",
  /must be one of: answered, kept as a tool, became a game, thrown away/,
  (root) => merge(root, record, { ending: { ...ending, kind: "failed" } }),
);
refuses("an ending without a lesson", /"ending" needs "lesson"/, (root) =>
  merge(root, record, { ending: { ...ending, lesson: undefined } }),
);
refuses(
  "a thrown away experiment that is still here",
  /ended as "thrown away", but \d+ of its files are still here/,
  (root) => merge(root, record, { ending }),
);
refuses(
  "a tool that never arrived",
  /says it moved to libraries\/wind, which does not exist/,
  (root) =>
    merge(root, record, {
      ending: {
        ...ending,
        kind: "kept as a tool",
        movedTo: "libraries/wind",
      },
    }),
);
refuses("a game that moved without an address", /does not say where it lives now/, (root) =>
  merge(root, record, { ending: { ...ending, kind: "became a game" } }),
);
const closeAs = (more: object) => (root: string) => {
  rmSync(join(root, "experiments/boats"), { recursive: true });
  put(root, record, {
    ...experiment,
    ending: { ...ending, ...more },
  });
};
accepts("an experiment that is thrown away", closeAs({}));
accepts(
  "an experiment that was kept as a tool",
  closeAs({ kind: "kept as a tool", movedTo: tool }),
);
accepts(
  "an experiment that became a game",
  closeAs({ kind: "became a game", movedTo: "games/kites" }),
);
accepts(
  "an experiment that became a private game",
  closeAs({ kind: "became a game", movedTo: "a private repository" }),
);
accepts("an answered experiment that is kept to look at", (root) =>
  merge(root, record, {
    ending: { kind: "answered", verdict: "yes", lesson: "Wind helps" },
  }),
);

refuses("a missing picture", /uses \.\/art\/kite\.png, which is not here/, (root) =>
  put(root, "games/kites/wind.ts", 'const kite = "./art/kite.png";'),
);
refuses(
  "a picture named in the wrong capitals",
  /uses \.\/art\/Light\.svg, which is not here/,
  (root) => put(root, "games/kites/wind.ts", 'const light = "./art/Light.svg";'),
);

refuses("a game that may be sold", /games\/kites\/game\.json may be sold one day/, (root) =>
  merge(root, "games/kites/game.json", { mayBeSold: true }),
);
accepts(
  "a game that may be sold, in a private repository",
  (root) => merge(root, "games/kites/game.json", { mayBeSold: true }),
  elsewhere,
);
refuses(
  "a game that was for sale in an older commit",
  /game\.json in commit \w{8} said that the game may be sold/,
  (root) => {
    merge(root, "games/kites/game.json", { mayBeSold: true });
    commit(root);
    merge(root, "games/kites/game.json", { mayBeSold: false });
    commit(root);
  },
);
