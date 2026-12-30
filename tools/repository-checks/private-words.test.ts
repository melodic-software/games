import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, cpSync, mkdtempSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

import { house } from "./repository.ts";
import { askGit, isOnThisComputer } from "./run.ts";
import { addLibraryWithPicture, addTool, commit, put, tryChecks } from "./try-checks.ts";

const { accepts, refuses, reportAfter, good, workshop, elsewhere } = tryChecks((root) => {
  addLibraryWithPicture(root, "kites");
});

const nameList = (root: string, path: string): void => {
  askGit(root, "config", "games.privateWords", path);
};
const keepPrivate = (root: string, list = "# Not told yet\n\nPaper Moon\nÉda Marble\n"): void => {
  const folder = mkdtempSync(join(dirname(root), "list-"));
  put(folder, "words.txt", list);
  nameList(root, join(folder, "words.txt"));
};

for (const [name, text] of [
  ["as it is written", "// As in paper moon, but smaller"],
  ["in the name of something", "export const isPaperMoonOpen = true;"],
  ["in a path", 'export const from = "paper-moon/tide";'],
  ["in capitals", "export const PAPER_MOON = 1;"],
  ["with a number behind it", "export const paperMoon2 = 1;"],
  ["with a dot", 'export const id = "paper.moon";'],
  ["in an address", 'export const at = "?a=1%20Paper%20Moon%20b";'],
  ["with a plus", 'export const at = "?q=paper+moon";'],
  ["for more than one", "// Two paper moons"],
  ["over two lines of a comment", "/*\n * As in paper\n * moon\n */"],
] as const) {
  refuses(
    `a private name ${name}`,
    /tide\.ts says what must stay private: line 3 of your list/,
    (root) => {
      keepPrivate(root);
      put(root, "libraries/kites/browser/tide.ts", `${text}\n`);
    },
  );
}
refuses(
  "a private name with letters that not every language has",
  /tide\.ts says what must stay private: line 4 of your list/,
  (root) => {
    keepPrivate(root);
    put(root, "libraries/kites/browser/tide.ts", "// By éda marble\n");
  },
);
refuses("a private name in a file with two bytes for each letter", /tide\.txt says/, (root) => {
  keepPrivate(root);
  put(root, "libraries/kites/browser/tide.txt", Buffer.from("Paper Moon\n", "utf16le"));
});
accepts("words that only look like a private name", (root) => {
  keepPrivate(root);
  put(
    root,
    "libraries/kites/browser/tide.ts",
    '// Newspaper moons, Léda Marble, moonlight on paper. Moon\nexport const p = "paper";\n',
  );
});

refuses(
  "a private name as the name of a file",
  /^The name of a file .* line 4 of your list/,
  (root) => {
    keepPrivate(root);
    put(root, "libraries/kites/browser/éda-marble.ts", "export {};\n");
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
refuses("a private name that a later commit takes out", /tide\.ts in commit \w{8} says/, (root) => {
  keepPrivate(root);
  put(root, "libraries/kites/browser/tide.ts", "// Paper Moon\n");
  commit(root);
  put(root, "libraries/kites/browser/tide.ts", "// Something\n");
  commit(root);
});

test("a private name that is taken out and not committed yet is told once", async () => {
  const { problems } = await reportAfter((root) => {
    keepPrivate(root);
    put(root, "libraries/kites/browser/tide.ts", "// Paper Moon\n");
    commit(root);
    put(root, "libraries/kites/browser/wind.ts", "export {};\n");
    commit(root);
    put(root, "libraries/kites/browser/tide.ts", "// Something\n");
  });
  const told = problems.filter(({ where }) =>
    /^libraries\/kites\/browser\/tide\.ts in commit/.test(where),
  );
  assert.equal(told.length, 1);
});

const nameTide = (root: string): void => {
  askGit(root, "mv", "libraries/kites/browser/paper-moon.ts", "libraries/kites/browser/tide.ts");
  commit(root);
};
refuses(
  "the old name of a file that only got another name later",
  /^libraries\/kites\/browser\/\[line 3 of your list\]\.ts in commit \w{8} says what must stay private.*Do not push/,
  (root) => {
    keepPrivate(root);
    put(root, "libraries/kites/browser/paper-moon.ts", "export {};\n");
    commit(root);
    nameTide(root);
  },
);
accepts("an old name that a server has already", (root) => {
  keepPrivate(root);
  put(root, "libraries/kites/browser/paper-moon.ts", "export {};\n");
  commit(root);
  askGit(root, "update-ref", "refs/remotes/origin/main", "HEAD");
  put(root, "libraries/kites/browser/wind.ts", "export {};\n");
  commit(root);
  nameTide(root);
});

test("no check prints the word, only the line of the list", async () => {
  const report = await reportAfter((root) => {
    keepPrivate(root);
    put(
      root,
      "libraries/kites/browser/paper-moon.ts",
      'import "./paper-moon.ts";\n// Paper Moon\n',
    );
    addTool(root, "paper-moon");
  });
  report.cannotCheck("libraries/paper-moon", 'Whether it starts. "paper-moon" is not here');
  const { problems, gaps } = report;
  const printed = JSON.stringify([problems, [...gaps]]);
  assert.match(printed, /imports itself: libraries\/kites\/browser\/\[line 3 of your list\]/);
  assert.match([...gaps.keys()].join("\n"), /Whether it starts\. "\[line 3 of your list\]" is not/);
  assert.doesNotMatch(printed, /paper.?moon/i);
});

function checkBeforePush(root: string, told: string): string {
  put(root, ".git/told", told);
  const heard = join(root, ".git/heard");
  const words = [
    "tools/repository-checks/commands/check.ts",
    "--root",
    root,
    "--files-only",
    "--before-push",
  ];
  const [input, output] = [openSync(join(root, ".git/told"), "r"), openSync(heard, "w")];
  spawnSync(process.execPath, words, {
    cwd: house,
    stdio: [input, output, "inherit"],
  });
  closeSync(input);
  closeSync(output);
  return readFileSync(heard, "utf8");
}
test("a push is held to the branches it sends, and not to the one that is checked out", () => {
  const root = mkdtempSync(join(workshop, "push-"));
  cpSync(good, root, { recursive: true });
  keepPrivate(root);
  commit(root);
  askGit(root, "switch", "--quiet", "--create", "other");
  const token = ["ghp", "wWPw5k4aXcaT4fNP0UcnZwJUVFk6LO0pINUx"].join("_");
  put(root, "libraries/kites/browser/paper-moon.ts", `const token = "${token}";\n`);
  commit(root, "feat: the Paper Moon");
  const tip = askGit(root, "rev-parse", "HEAD").trim();
  askGit(root, "switch", "--quiet", "-");
  const nothing = "0".repeat(40);

  const refused = checkBeforePush(
    root,
    `refs/heads/other ${tip} refs/heads/paper-moon ${nothing}\n`,
  );
  assert.match(refused, /The branch\n {2}says/);
  assert.match(refused, /The message of commit/);
  assert.match(refused, /\[line 3 of your list\]\.ts in commit \w{8}\n {2}says/);
  if (isOnThisComputer("gitleaks")) {
    assert.match(
      refused,
      /\[line 3 of your list\]\.ts in commit \w{8}\n {2}held what looks like a/,
    );
  }
  assert.doesNotMatch(refused, /paper.?moon/i);

  const clean = askGit(root, "rev-parse", "HEAD").trim();
  for (const told of [
    `refs/heads/main ${clean} refs/heads/main ${nothing}\n`,
    `(delete) ${nothing} refs/heads/paper-moon ${tip}\n`,
    "",
  ]) {
    const passed = checkBeforePush(root, told);
    assert.match(passed, /files looked at/);
    assert.doesNotMatch(passed, /must stay private/);
  }

  askGit(root, "switch", "--quiet", "other");
  assert.match(checkBeforePush(root, ""), /The message of commit/);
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
  keepPrivate(root, "# None\n---\n"),
);
accepts(
  "a private name in a private repository",
  (root) => {
    keepPrivate(root);
    put(root, "libraries/kites/browser/tide.ts", "// Paper Moon\n");
  },
  elsewhere,
);
test("a computer without a list says that nobody looked", async () => {
  const { gaps } = await reportAfter((root) => nameList(root, ""));
  assert.match([...gaps.keys()].join(), /a name is in here that must stay private\. .* no list/);
});
