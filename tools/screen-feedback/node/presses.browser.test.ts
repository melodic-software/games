import { test } from "node:test";

import type { Page } from "playwright-core";

import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

const rounds = 120;
interface Key {
  readonly says: string;
  readonly x: number;
  readonly y: number;
}

const keyNamed = (person: Person, names: readonly string[]): Promise<Key> =>
  person.look((root, wanted) => {
    const nameOf = (one: HTMLElement): string => (one.ariaLabel ?? one.textContent).trim();
    const key = [...root.querySelectorAll<HTMLElement>("button")].find(
      (one) => one.checkVisibility() && wanted.includes(nameOf(one)),
    );
    if (!key) {
      throw new Error(`There is no ${wanted}`);
    }
    const { x, y, width, height } = key.getBoundingClientRect();
    return { says: `${nameOf(key)} ${key.ariaPressed}`, x: x + width / 2, y: y + height / 2 };
  }, names);

async function pressTwice(page: Page, { x, y }: Key): Promise<unknown[]> {
  await page.evaluate(() => Reflect.set(globalThis, "pressesSeen", []));
  await page.mouse.move(x, y);
  for (const _press of ["first", "second"]) {
    await page.mouse.down();
    await page.mouse.up();
  }
  await page.waitForTimeout(300);
  return page.evaluate<unknown[]>(() => Reflect.get(globalThis, "pressesSeen"));
}

async function countRounds(page: Page, person: Person, names: readonly string[]) {
  const counts: Record<string, number> = {};
  for (let round = 0; round < rounds; round += 1) {
    const before = await keyNamed(person, names);
    const seen = await pressTwice(page, before);
    const after = await keyNamed(person, names);
    const end = after.says === before.says ? "right" : "wrong";
    const asked = seen[0] === seen[1] ? "asked the same twice" : "asked the opposite";
    const kind = `${end}, ${seen.length} presses, ${asked}`;
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

for (const kind of kinds) {
  test(kind, { timeout: 400_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const page = await (await newProfile(kind, cleanUp)).newPage();
    const { url } = await serveWithTool(cleanUp);
    await page.goto(`${url}page`);
    const person = await personAt(page);
    await pointAt(page, person, "#save");
    await person.write("Too small");
    await page.keyboard.press("Enter");
    await person.seesNoLonger("Send now");
    const tell = (name: string, counts: unknown): unknown =>
      process.stdout.write(`RESULT ${kind} ${name} ${JSON.stringify(counts)}\n`);
    tell("Show marks", await countRounds(page, person, ["Show marks"]));
    const { says } = await keyNamed(person, ["Show marks"]);
    if (says !== "Show marks true") {
      await person.press("Show marks");
    }
    await person.press("1");
    await person.seesKey("Hide this mark");
    tell("Hide", await countRounds(page, person, ["Hide this mark", "Show this mark"]));
  });
}
