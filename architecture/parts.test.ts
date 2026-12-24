import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import test from "node:test";

import { realUsers } from "./checks/uses.ts";
import { looseWordsIn } from "./loose-words.ts";
import { makeGame } from "./make-game.ts";
import { openRepository } from "./repository.ts";
import { askGit } from "./run.ts";
import { addTool, commit, merge, put, tryChecks } from "./try-checks.ts";

const { accepts, refuses, reportAfter, good, workshop, elsewhere } = tryChecks((root) => {
  makeGame(root, { folder: "games/kites", engine: "browser", mayBeSold: false });
  makeGame(root, { folder: "games/lamps", engine: "browser", mayBeSold: false });
  addTool(root, "counting");
});
const part = "capabilities/counting";

refuses(
  "files that import each other, also through a third and by a type",
  /games\/kites\/one\.ts imports itself: games\/kites\/one\.ts -> .*two\.ts -> .*three\.ts -> /,
  (root) => {
    put(root, "games/kites/one.ts", 'import { two } from "./two.ts";\nexport const one = two;\n');
    put(root, "games/kites/two.ts", 'export {\n  three as two,\n} from "./three";\n');
    put(root, "games/kites/three.ts", 'import type { one } from "./one.ts";\n');
  },
);
accepts("files that share a third, and a circle in code that others wrote", (root) => {
  put(root, "games/kites/one.ts", 'import "./two.ts";\nimport "./three.ts";\n');
  put(root, "games/kites/two.ts", 'import "./three.ts";\n');
  put(root, "games/kites/three.ts", "export {};\n");
  put(root, "games/kites/vendor/knot/a.ts", 'import "./b.ts";\n');
  put(root, "games/kites/vendor/knot/b.ts", 'import "./a.ts";\n');
  put(root, "games/kites/vendor/knot/LICENSE", "MIT\n");
});

const addCommand = (root: string, manifest: object): void => {
  const folder = "capabilities/timing/command";
  put(root, "capabilities/timing/capability.json", {
    summary: "Times",
    useWhen: ["You time"],
    pieces: { command: { test: ["node", "--test"] } },
  });
  put(root, `${folder}/package.json`, { name: "@melodic-software/timing-command", ...manifest });
  put(root, `${folder}/clock.ts`, "export const clock = 1;\n");
};
const usesClock = (root: string): void =>
  merge(root, `${part}/typescript/package.json`, {
    devDependencies: { "@melodic-software/timing-command": "*" },
  });
refuses("a library whose door is elsewhere", /has another door than the rest, or none/, (root) =>
  merge(root, `${part}/typescript/package.json`, { exports: "./next.ts" }),
);
refuses("a part under another name", /Write "name": "@melodic-software\/counting"/, (root) =>
  merge(root, `${part}/typescript/package.json`, { name: "@melodic-software/numbers" }),
);
refuses(
  "a command that others use, with every file open to them",
  /timing\/command\/package\.json is used by capabilities\/counting\/typescript, and has no door/,
  (root) => {
    addCommand(root, {});
    usesClock(root);
  },
);
accepts("a command that nobody uses, and a library that offers one more file", (root) => {
  addCommand(root, {});
  merge(root, `${part}/typescript/package.json`, {
    exports: { ".": "./index.ts", "./colors.json": "./colors.json" },
  });
});
accepts("a command that says what others may use", (root) => {
  addCommand(root, { exports: { "./clock.ts": "./clock.ts" } });
  usesClock(root);
});
refuses(
  "a part that is read behind its door",
  /look\.ts:2 looks for the folder of a part, to read what lies behind its door/,
  (root) =>
    put(
      root,
      "games/kites/look.ts",
      'const part = "@melodic-software/counting";\nexport const look = join(dirname(fileURLToPath(import.meta.resolve(part))), "look.css");\n',
    ),
);

const twoJobs = `export function ${["load", "Or", "Save"].join("")}(): void {}\n`;
refuses(
  "a name in shared code that hides two jobs",
  /calls something loadOrSave, and "or"/,
  (root) => put(root, `${part}/typescript/keep.ts`, twoJobs),
);
accepts("a name that only sounds like it, and any name inside a game", (root) => {
  put(root, `${part}/typescript/keep.ts`, "export const orderOfSand = 1;\n");
  put(root, "games/kites/keep.ts", twoJobs);
});

const usesPart = (root: string, folder: string): void => {
  merge(root, `${folder}/package.json`, { dependencies: { "@melodic-software/counting": "*" } });
  put(root, `${folder}/count.ts`, 'export { next } from "@melodic-software/counting";\n');
};
const unproven = (root: string): void =>
  merge(root, `${part}/capability.json`, { provenBy: undefined });
refuses("a part that nobody uses", /counting has no real use and does not say so/, unproven);
refuses(
  "a part with one use that keeps quiet about it",
  /has only one real use, games\/kites, and does not say so/,
  (root) => {
    unproven(root);
    usesPart(root, "games/kites");
  },
);
accepts("a part with two uses", (root) => {
  unproven(root);
  usesPart(root, "games/kites");
  usesPart(root, "games/lamps");
});
refuses("a use that is only a stand-in", /has only one real use, games\/kites/, (root) => {
  unproven(root);
  usesPart(root, "games/kites");
  usesPart(root, "games/lamps");
  put(root, "games/lamps/lamp.test.ts", 'test.todo("goes out");\n');
});
refuses("a use that is only asked for, or only in a test", /has no real use/, (root) => {
  unproven(root);
  usesPart(root, "games/kites");
  rmSync(join(root, "games/kites/count.ts"));
  usesPart(root, "games/lamps");
  rmSync(join(root, "games/lamps/count.ts"));
  put(root, "games/lamps/count.test.ts", 'import { next } from "@melodic-software/counting";\n');
});
refuses("a part with a test that is only promised", /promises a test that does not exist/, (root) =>
  put(root, `${part}/typescript/more.test.ts`, 'test("counts down", { todo: true }, () => {});\n'),
);
test("a part with one use is named at the end of every run", async () => {
  const { gaps } = await reportAfter(() => {});
  assert.deepEqual(
    gaps.get("Whether it fits a second real use. Proven by: One game in a private repository"),
    [part],
  );
});
test("two pieces of one part are one use", () => {
  const root = mkdtempSync(join(workshop, "uses-"));
  cpSync(good, root, { recursive: true });
  for (const piece of ["typescript", "three"]) {
    put(root, `capabilities/flags/${piece}/index.ts`, 'import "@melodic-software/counting";\n');
  }
  assert.deepEqual(realUsers(openRepository(root), "counting"), ["capabilities/flags"]);
});

const inPage = (line: string): string =>
  `export function show(node: HTMLElement): void {\n  ${line}\n}\n`;
refuses(
  "words of a library in its code, without a file of words anywhere",
  /show\.ts:2 says "Press a part" to people, in the code\. Move the text to .*typescript\/words\/en\.json/,
  (root) => put(root, `${part}/typescript/show.ts`, inPage('node.textContent = "Press a part";')),
);
refuses("words that a page only imports", /names\.ts:1 says "Nothing yet\."/, (root) => {
  addCommand(root, {});
  put(
    root,
    "capabilities/timing/command/page.ts",
    `import { empty } from "./names.ts";\n${inPage("node.append(empty);")}`,
  );
  put(root, "capabilities/timing/command/names.ts", 'export const empty = "Nothing yet.";\n');
});
accepts(
  "what a command says to whoever started it, and what an error says to a builder",
  (root) => {
    addCommand(root, {});
    put(root, "capabilities/timing/command/say.ts", 'export const missing = "Give it a file.";\n');
    put(root, `${part}/typescript/show.ts`, inPage('throw new Error("Give it a node");'));
  },
);
test("words are told apart from what is for the program", () => {
  for (const [code, text] of [
    ['make("p", {}, "Press a part");', "Press a part"],
    ['node.title = "values";', "values"],
    ['node.setAttribute("title", "off");', "off"],
    ['make("input", { "aria-label": "name" });', "name"],
    ['node.innerHTML = "<p>Press a part</p>";', "Press a part"],
    ['node.innerHTML = `<i class="lamp" title="on"></i>`;', "on"],
    ["say(`$" + "{count} are left over`);", "0 are left over"],
    ['throw new RangeError("Give a number");', "Give a number"],
    ['node.innerHTML = `<path d="M3 8.4l3.2 3.2" class="line"/>`;', undefined],
    ['node.className = "head of page";', undefined],
    ['node.setAttribute("class", "head of page");', undefined],
    ['cap(close, "small latch");', undefined],
    ['import { a } from "./Some file.ts";', undefined],
    ['if (event.key === "Escape") close();', undefined],
    ['node.querySelector("dialog button of it");', undefined],
    ['const context = canvas.getContext("webgpu") ?? "WebGPU";', undefined],
    ['word("views.title");', undefined],
  ] as const) {
    const found = looseWordsIn("some.ts", code).map((one) => one.text);
    assert.deepEqual(found, text === undefined ? [] : [text], code);
  }
});

const nameList = (root: string, path: string): void => {
  askGit(root, "config", "games.privateWords", path);
};
const keepPrivate = (root: string, list = "# Not told yet\n\nPaper Moon\nAda Marble\n"): void => {
  const folder = mkdtempSync(join(dirname(root), "list-"));
  put(folder, "words.txt", list);
  nameList(root, join(folder, "words.txt"));
};
for (const [name, text] of [
  ["as it is written", "// As in paper moon, but smaller"],
  ["in the name of something", "export const isPaperMoonOpen = true;"],
  ["in an address", 'export const from = "paper-moon/tide";'],
  ["in capitals", "export const PAPER_MOON = 1;"],
] as const) {
  refuses(
    `a private name ${name}`,
    /tide\.ts says what must stay private: line 3 of your list/,
    (root) => {
      keepPrivate(root);
      put(root, "games/kites/tide.ts", `${text}\n`);
    },
  );
}
refuses(
  "a private name as the name of a file",
  /^The name of a file .* line 4 of your list/,
  (root) => {
    keepPrivate(root);
    put(root, "games/kites/ada-marble.ts", "export {};\n");
  },
);
refuses("a private name in the name of a branch", /The branch says what must stay/, (root) => {
  keepPrivate(root);
  commit(root);
  askGit(root, "switch", "--quiet", "--create", "feat/paper-moon");
});
refuses("a private name in a message", /The message of commit \w+ says.*Do not push/, (root) => {
  keepPrivate(root);
  commit(root, "feat: lights\n\nFor Paper Moon.");
});
refuses("a private name that a later commit takes out", /A file in commit \w{8} says/, (root) => {
  keepPrivate(root);
  put(root, "games/kites/tide.ts", "// Paper Moon\n");
  commit(root);
  put(root, "games/kites/tide.ts", "// Something\n");
  commit(root);
});
refuses("a list inside this repository", /The list of private words lies inside this/, (root) => {
  put(root, "docs/words.txt", "Paper Moon\n");
  nameList(root, join(root, "docs/words.txt"));
});
refuses(
  "a list that is gone",
  /could not be looked for: .* names a file that is not there/,
  (root) => nameList(root, join(root, "../gone.txt")),
);
refuses("a list without words", /The list of private words is empty/, (root) =>
  keepPrivate(root, "# None\n"),
);
accepts("words that only look like a private name", (root) => {
  keepPrivate(root);
  put(
    root,
    "games/kites/tide.ts",
    '// Newspaper moons, and Ada marbles\nexport const p = "paper";\n',
  );
});
accepts(
  "a private name in a private repository",
  (root) => {
    keepPrivate(root);
    put(root, "games/kites/tide.ts", "// Paper Moon\n");
  },
  elsewhere,
);
test("a computer without a list says that nobody looked", async () => {
  const { gaps } = await reportAfter((root) => nameList(root, ""));
  assert.match([...gaps.keys()].join(), /a name is in here that must stay private\. .* no list/);
});

const linkPart = (root: string, path = "capabilities/counting/typescript"): void => {
  const copy = join(root, "../copy");
  mkdirSync(copy, { recursive: true });
  cpSync(join(good, "capabilities"), join(copy, "capabilities"), { recursive: true });
  put(copy, "architecture/check.ts", "");
  rmSync(join(root, "capabilities"), { recursive: true });
  const target = relative(join(root, "games/kites"), join(copy, path));
  merge(root, "games/kites/package.json", {
    dependencies: { "@melodic-software/counting": `file:${target}` },
  });
  put(root, "games/kites/count.ts", 'export { next } from "@melodic-software/counting";\n');
};
accepts("a private game that links a part", (root) => linkPart(root), elsewhere);
refuses("a public game that links a part by its path", /reaches outside its own folder/, (root) =>
  linkPart(root),
);
test("a private game that links a part and goes around its door, or links something else", async () => {
  const { problems } = await reportAfter((root) => {
    linkPart(root, "capabilities/counting");
    put(
      root,
      "games/kites/wind.ts",
      'import "../../../copy/capabilities/counting/typescript/a.ts";\n',
    );
  }, elsewhere);
  const told = problems.map(({ where, what, fix }) => `${where} ${what}. ${fix}`).join("\n");
  assert.match(told, /asks for @melodic-software\/counting, which is no tool/);
  assert.match(told, /wind\.ts reaches outside .* npm install \.\.\/copy\/capabilities\/counting/);
});
