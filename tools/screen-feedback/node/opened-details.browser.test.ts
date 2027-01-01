import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { dropPicture, pointAt } from "./fixtures/work-on-page.ts";

const details = "Technical details that go along";
const contents = ["one line", "two lines", "three lines", "four lines", "a file"] as const;
const alwaysInSight = [".extras .fold", ".extras :last-child", ".details li"];
const inSightWithField = [...alwaysInSight, ".writing-field"];
const rooms = [
  {
    room: "by touch on a phone",
    options: { viewport: { width: 390, height: 844 }, hasTouch: true },
    inSightWithFile: inSightWithField,
  },
  {
    room: "at zoom 200 %",
    options: { viewport: { width: 640, height: 400 } },
    inSightWithFile: alwaysInSight,
  },
];

async function shareSeen(
  person: Person,
  selectors: readonly string[],
): Promise<Record<string, number>> {
  return await person.look(async (root, wanted) => {
    const shares = wanted.map(
      (selector) =>
        new Promise<[string, number]>((done) => {
          const one = root.querySelector(`.editor ${selector}`) ?? root.host;
          new IntersectionObserver(([entry], watch) => {
            watch.disconnect();
            done([selector, Math.round(100 * (entry?.intersectionRatio ?? 0))]);
          }).observe(one);
        }),
    );
    return Object.fromEntries(await Promise.all(shares));
  }, selectors);
}
const heightOfPanel = (person: Person): Promise<number> =>
  person.look((root) => root.querySelector<HTMLElement>(".desk")?.offsetHeight ?? 0);
const isBarInsideAnother = (person: Person): Promise<boolean> =>
  person.look((root) => {
    const scrolls = (one: Element | null | undefined): boolean =>
      one instanceof Element &&
      getComputedStyle(one).overflowY === "auto" &&
      one.scrollHeight > one.clientHeight;
    const details = root.querySelector(".editor .details");
    return scrolls(details) && scrolls(details?.closest(".editor-body"));
  });
const handOverState = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const state = { read: () => ({ about: "Warmth 21", now: 21 }), restore: () => undefined };
    Object.assign(globalThis, { screenFeedback: { state } });
  });
async function writeMore(
  { page, person }: { readonly page: Page; readonly person: Person },
  content: (typeof contents)[number],
): Promise<void> {
  await person.goToKey("Comment");
  if (content === "a file") {
    await dropPicture(person);
    await person.sees("small.png");
    return;
  }
  if (content !== "one line") {
    await page.keyboard.press("Shift+Enter");
  }
  await person.write("The title is easy to miss");
}

for (const kind of kinds) {
  for (const { room, options, inSightWithFile } of rooms) {
    test(`opened details leave the words and their key in sight ${room} in ${kind}`, {
      skip: whyNot(kind),
      timeout: 60_000,
    }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveWithTool(cleanUp);
      const page = await (await newProfile(kind, cleanUp, options)).newPage();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(`${url}page`);
      const person = await personAt(page);
      await handOverState(page);
      for (const thing of ["li:first-child button", "li:last-child button", "#note", "#save"]) {
        await page.click(thing);
      }
      await pointAt(page, person, "#save");
      await person.seesKey("Restore state");
      for (const content of contents) {
        await writeMore({ page, person }, content);
        const heightBefore = await heightOfPanel(person);
        await person.press(details);
        await person.sees("Last actions");
        const inSight = content === "a file" ? inSightWithFile : inSightWithField;
        const whole = Object.fromEntries(inSight.map((one) => [one, 100]));
        assert.deepEqual(await shareSeen(person, inSight), whole, content);
        assert.equal(await isBarInsideAnother(person), false, content);
        await person.press(details);
        await person.seesNoLonger("Last actions");
        assert.equal(await heightOfPanel(person), heightBefore, content);
      }
    });
  }
}
