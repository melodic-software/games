import assert from "node:assert/strict";
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { backToList, drivenAt, marked, replacedIn } from "./fixtures/acceptance.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const visible = [
  "libraries/{design-system,message-composer,tuning-panel,tuning-values}/{browser,core}/*.en.json",
  "tools/screen-feedback/browser/*.en.json",
  "tools/screen-feedback/schemas/feedback-{settings,theme}.schema.json",
];
const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const textsOf = (value: unknown): readonly string[] =>
  typeof value === "string"
    ? [value]
    : Object.values(typeof value === "object" && value ? value : {}).flatMap(textsOf);

const lookNames = [
  "accentColor",
  "radius",
  "panelRadius",
  "radiusFrom",
  "buttonHeight",
  "buttonDepth",
];
const newNames = [...lookNames, "breadcrumbs", "controls.position", "singleKeyShortcuts"];
const replacedNames = [
  "mainColor",
  "corners",
  "panelCorners",
  "cornersFrom",
  "keyHeight",
  "keyDepth",
  "actions",
  "controls.place",
  "letters",
];

test("no text of the tool has a word that was replaced", (t) => {
  const files = visible.flatMap((pattern) => globSync(pattern, { cwd: root }));
  assert.ok(files.length >= 5, `There are only ${files.join(", ")}.`);
  const found = files.flatMap((path) =>
    textsOf(read(join(root, path)))
      .filter((words) => !["Keys", "Keyboard shortcuts"].includes(words))
      .flatMap(replacedIn)
      .map((words) => `${path}: ${words}`),
  );
  t.diagnostic(`${files.length} files, ${found.length} texts`);
  assert.deepEqual(found, []);
});

test("settings and commands under their new names", { timeout: 300_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "words", "/acceptance/plants");
  const { page, person, press, step, note, write, loop } = run;
  const ask = run.ask as (request: unknown) => ReturnType<typeof run.ask>;
  const fileNow = (): string => readFileSync(loop.personFile, "utf8").replaceAll(/\s+/g, " ");

  await step("the names of the settings", async () => {
    const { settings } = await ask({ word: "settings" });
    const names = Object.keys(settings);
    note(`SETTINGS ${names.join(", ")}`);
    assert.deepEqual(
      newNames.filter((name) => !names.includes(name)),
      [],
      "Each new name is there.",
    );
    assert.deepEqual(
      replacedNames.filter((name) => names.includes(name)),
      [],
      "No replaced name is there.",
    );
  });
  await step("a replaced name is refused", async () => {
    for (const name of replacedNames) {
      await assert.rejects(
        ask({ word: "set", name, scope: "user", value: "off" }),
        (error: Error) => {
          note(`REFUSED ${name}: ${error.message.slice(0, 300)}`);
          return true;
        },
      );
    }
  });
  await step("collapsed is stored", async () => {
    await press("Collapse");
    await page.waitForTimeout(800);
    note(`FILE ${fileNow()}`);
    assert.match(fileNow(), /"isCollapsed": ?true/);
    await press("Expand");
  });
  await step("floating is stored", async () => {
    await press("Position");
    await press("Floating");
    await page.waitForTimeout(800);
    note(`FILE ${fileNow()}`);
    assert.match(fileNow(), /"position": ?"floating"/);
  });
  await step("drafts in the answers", async () => {
    await marked(run, "#new");
    await write("Wider");
    await press("Add");
    await person.sees("Draft");
    const answer = JSON.stringify(await ask({ word: "listen", seconds: 1 }));
    note(`LISTEN ${answer.slice(0, 900)}`);
    assert.match(answer, /"draftCount":1/);
    assert.deepEqual(replacedIn(answer), []);
  });
  await step("sent, and then read", async () => {
    await press("Send all");
    await person.seesNoLonger("Draft");
    await person.sees("Sent");
    await run.hears();
    await person.sees("Read");
  });
  await step("a file with replaced names", async () => {
    await backToList(run);
    const old = {
      corners: 2,
      mainColor: "opposite",
      letters: false,
      windows: { panel: { place: "loose", isFolded: false } },
    };
    writeFileSync(loop.personFile, JSON.stringify(old));
    await page.waitForTimeout(800);
    await page.reload();
    await page.waitForTimeout(1200);
    note(
      `SETTINGS with an old file: ${JSON.stringify(await ask({ word: "settings" })).slice(-1200)}`,
    );
    await press("Expand");
    await person.sees("Comments");
  });
  assert.deepEqual(run.failed(), []);
});

test("the help names no replaced word", { timeout: 120_000 }, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const run = await drivenAt(cleanUp, "words-help", "/acceptance/plants");
  const words = ["open", "listen", "comments", "find", "callouts", "settings", "set", "request"];
  const answers = await Promise.all(
    words.map(async (word) => JSON.stringify((await run.loop.run([word, "--help"])).answer)),
  );
  const lines = answers.flatMap((help) => help.split("\\n"));
  run.note(`HELP ${lines.length} lines`);
  const file = join(process.env.ACCEPTANCE_PICTURES ?? "/tmp/acceptance-pictures", "help.txt");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, lines.join("\n"));
  assert.ok(existsSync(file) && lines.length > 20);
  const stays = /called by its key|passwords or keys|"values\\?" are values of the page/;
  assert.deepEqual(lines.filter((line) => !stays.test(line)).flatMap(replacedIn), []);
});
