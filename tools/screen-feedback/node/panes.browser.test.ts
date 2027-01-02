import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { suite, test } from "node:test";

import { type Loop, openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

type Part = "comments" | "conversation" | "files";
const partsNow = (person: Person): Promise<Part[]> =>
  person.look((root) =>
    (
      [
        ["comments", ".thread-list"],
        ["conversation", ".editor .writing"],
        ["files", ".all-files"],
      ] as const
    )
      .filter(([, selector]) => root.querySelector(selector)?.checkVisibility())
      .map(([name]) => name),
  );
async function shows(person: Person, ...wanted: Part[]): Promise<void> {
  assert.deepEqual(await valueAtLast(() => partsNow(person), wanted), wanted);
}
const edgesNow = (person: Person) =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".pane-edge")]
      .filter((edge) => edge.checkVisibility())
      .map((edge) => {
        const { x, y, width, height } = edge.getBoundingClientRect();
        const before = edge.previousElementSibling?.getBoundingClientRect();
        return {
          middle: { x: x + width / 2, y: y + height / 2 },
          before: { width: before?.width ?? 0, height: before?.height ?? 0 },
          value: Number(edge.ariaValueNow),
          lies: edge.ariaOrientation,
        };
      }),
  );
async function edge(person: Person, at = 0) {
  return (await edgesNow(person))[at] ?? assert.fail(`no edge ${at}`);
}
const near = (one: number, other: number): boolean => Math.abs(one - other) < 2;
const keptIn = ({ personFile }: Loop) => JSON.parse(readFileSync(personFile, "utf8")).windows;

async function openAt(cleanUp: AsyncDisposableStack, position: "left" | "right" | "bottom") {
  const loop = await openLoop(cleanUp);
  const page = await loop.open("/page");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 800 });
  const person = await personAt(page);
  const measures = join(loop.folder, "measures.csv");
  writeFileSync(measures, "a,b");
  await person.press("Whole page");
  const chooser = page.waitForEvent("filechooser");
  await person.press("Add files");
  await (await chooser).setFiles(measures);
  await person.write("See this");
  await person.seesNoLonger("Saving file");
  await page.keyboard.press("Enter");
  await person.seesNoLonger("Send now");
  await loop.ask({ word: "set", scope: "user", name: "windows.panel", value: { position } });
  return { loop, page, person };
}

const inkBeforeTitles = (person: Person): Promise<number[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".pane")]
      .filter((pane) => pane.querySelector(".pane-collapse")?.checkVisibility())
      .map((pane) => {
        const line = pane.querySelector(".pane-collapse path");
        const half = line
          ? (Number.parseFloat(getComputedStyle(line).strokeWidth) *
              (line.closest("svg")?.clientWidth ?? 0)) /
            32
          : Number.NaN;
        const ink = (line?.getBoundingClientRect().left ?? Number.NaN) - half;
        return Math.round(ink - pane.getBoundingClientRect().left);
      }),
  );

suite("the panes of a whole side", () => {
  for (const [position, sizes] of [
    ["left", [100, 160]],
    ["right", [100, 160]],
    ["bottom", [100]],
  ] as const) {
    test(`the arrows before the titles begin at the edge, ${position}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { loop, person } = await openAt(cleanUp, position);
      await person.press("1");
      await shows(person, "comments", "conversation", "files");
      for (const value of sizes) {
        await loop.ask({ word: "set", scope: "user", name: "textSize", value });
        const atEdge = [0, 0, 0];
        assert.deepEqual(
          await valueAtLast(() => inkBeforeTitles(person), atEdge),
          atEdge,
          `${value} %`,
        );
      }
    });
  }
  test("list, conversation and files stand together where there is room", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openAt(cleanUp, "left");
    await shows(person, "comments", "files");
    await person.press("1");
    await shows(person, "comments", "conversation", "files");
    await person.press("Collapse Conversation");
    await shows(person, "comments", "files");
    await person.press("1");
    await shows(person, "comments", "conversation", "files");
    await person.press("Detach Conversation");
    await shows(person, "comments", "conversation", "files");
    assert.equal((await edgesNow(person)).length, 1, "the files have an edge with the list");
    await person.press("In the panel");
    await page.keyboard.press("Escape");
    await shows(person, "comments", "files");

    await page.setViewportSize({ width: 1280, height: 400 });
    await shows(person, "comments");
    await person.press("1");
    await shows(person, "conversation");
  });

  test("an edge moves by hand and by key, and stays where it was put", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp, "left");
    await shows(person, "comments", "files");
    const start = await edge(person);
    assert.equal(start.lies, "horizontal");
    await page.mouse.move(start.middle.x, start.middle.y);
    await page.mouse.down();
    await page.mouse.move(start.middle.x, start.middle.y - 60, { steps: 4 });
    await page.waitForTimeout(300);
    await page.mouse.move(start.middle.x, start.middle.y - 100, { steps: 2 });
    await page.mouse.up();
    const pulled = await edge(person);
    assert.ok(near(pulled.middle.y, start.middle.y - 100), JSON.stringify([start, pulled]));
    await person.look((root) =>
      root.querySelector<HTMLElement>(".pane-edge:not([hidden])")?.focus(),
    );
    await page.keyboard.press("ArrowDown");
    const moved = await edge(person);
    assert.ok(near(moved.middle.y, pulled.middle.y + 24), JSON.stringify([pulled, moved]));
    assert.ok(moved.value > pulled.value);
    await person.press("Collapse Files");
    await shows(person, "comments");
    const isCollapsed = (): boolean => keptIn(loop).files.isCollapsed === true;
    assert.equal(await valueAtLast(async () => isCollapsed(), true), true);

    await page.reload();
    const again = await personAt(page);
    await shows(again, "comments");
    await again.press("Expand Files");
    await shows(again, "comments", "files");
    assert.ok(near((await edge(again)).middle.y, moved.middle.y), "the edge is where it was");
  });

  test("a pane moves up by mouse and by key, and stays there", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { loop, page, person } = await openAt(cleanUp, "left");
    const heads = (one: Person): Promise<string[]> =>
      one.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".pane")].map(
          (pane) => pane.querySelector(".pane-collapse")?.ariaLabel?.split(" ").at(-1) ?? "",
        ),
      );
    const standAs = async (one: Person, ...wanted: string[]): Promise<void> =>
      assert.deepEqual(await valueAtLast(() => heads(one), wanted), wanted);
    await standAs(person, "Comments", "Conversation", "Files");
    await person.seesNoKey("Move Comments up");
    await person.press("Move Files up");
    await standAs(person, "Comments", "Files", "Conversation");
    await person.press("1");
    await shows(person, "comments", "conversation", "files");
    await person.write("Wider");
    await person.goToKey("Move Files up");
    await page.keyboard.press("Enter");
    await standAs(person, "Files", "Comments", "Conversation");
    assert.equal(await person.focused(), "Collapse Files", "its own key is gone at the top");
    assert.match(await person.words("Comment"), /Wider/);
    await person.goToKey("Move Conversation up");
    await page.keyboard.press("Enter");
    await standAs(person, "Files", "Conversation", "Comments");
    assert.equal(await person.focused(), "Move Conversation up");
    const before = await edge(person, 1);
    await person.look((root) =>
      [...root.querySelectorAll<HTMLElement>(".pane-edge")].at(1)?.focus(),
    );
    await page.keyboard.press("ArrowUp");
    assert.ok(near((await edge(person, 1)).middle.y, before.middle.y - 24));
    const kept = ["files", "conversation", "comments"];
    assert.deepEqual(await valueAtLast(async () => keptIn(loop).panel.panes, kept), kept);
    await page.reload();
    await standAs(await personAt(page), "Files", "Conversation", "Comments");
  });

  test("at the bottom the panes stand beside each other", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openAt(cleanUp, "bottom");
    await person.press("1");
    await shows(person, "comments", "conversation", "files");
    const before = await edge(person, 1);
    assert.equal(before.lies, "vertical");
    await person.look((root) =>
      [...root.querySelectorAll<HTMLElement>(".pane-edge")].at(1)?.focus(),
    );
    await page.keyboard.press("ArrowLeft");
    assert.ok(near((await edge(person, 1)).middle.x, before.middle.x - 24));
    await page.setViewportSize({ width: 700, height: 800 });
    await shows(person, "conversation");
  });
});
