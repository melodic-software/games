import assert from "node:assert/strict";
import { test } from "node:test";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { comment } from "./fixtures/stage.ts";

test("measure the mouse tooltip and the fading", async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask } = await openLoop(cleanUp);
  const page = await open("/next");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 800 });
  const person = await personAt(page);
  await person.seesKey("Settings");
  await person.look((root) => {
    const noted: string[] = [];
    Reflect.set(globalThis, "noted", noted);
    const say = (words: string): void => {
      noted.push(`${Math.round(performance.now())} ${words}`);
    };
    for (const kind of [
      "pointerover",
      "pointermove",
      "pointerleave",
      "pointerdown",
      "focusin",
      "focusout",
      "keydown",
      "click",
    ]) {
      root.addEventListener(
        kind,
        (event) => {
          const at = event.target instanceof Element ? event.target : undefined;
          const named = at?.closest("[title],[aria-description]");
          say(
            `${kind} trusted ${event.isTrusted} on ${at?.localName}.${at?.getAttribute("class")} title ${named?.getAttribute("title")} description ${named?.getAttribute("aria-description")}`,
          );
        },
        true,
      );
    }
    const see = new MutationObserver((changes) => {
      for (const { attributeName, target } of changes) {
        const node = target as HTMLElement;
        say(
          `${node.className} ${attributeName}=${node.getAttribute(attributeName ?? "")} opacity ${getComputedStyle(node).opacity}`,
        );
      }
    });
    const desk = root.querySelector(".desk");
    if (desk) {
      see.observe(desk, { attributes: true });
    }
    const tip = root.querySelector(".tip");
    tip?.addEventListener("toggle", (event) =>
      say(`tip ${Reflect.get(event, "newState")} ${tip.textContent}`),
    );
  });
  const all: string[] = [];
  const tell = async (name: string): Promise<void> => {
    const noted = (await page.evaluate(() =>
      Reflect.get(globalThis, "noted").splice(0),
    )) as string[];
    const now = await person.look((root) => {
      const box = (node: Element | null): string => JSON.stringify(node?.getBoundingClientRect());
      return `tips ${root.querySelectorAll(".tip").length} desk ${box(root.querySelector(".desk"))} low ${box(document.getElementById("low"))} mark ${box(root.querySelector(".mark"))}`;
    });
    all.push(...noted);
    t.diagnostic([name, ...noted, now].join("\n    "));
  };
  await page.mouse.move(5, 5);
  const settings = await person.look((root) => {
    const { x = 0, y = 0 } =
      root.querySelector('[aria-label="Settings"]')?.getBoundingClientRect() ?? {};
    return { x: x + 8, y: y + 8 };
  });
  await page.mouse.move(settings.x, settings.y);
  await page.waitForTimeout(900);
  await tell("over Settings");
  await page.mouse.move(settings.x + 2, settings.y, { steps: 2 });
  await page.waitForTimeout(900);
  await tell("moved on Settings");
  await person.press("Place");
  const row = await person.look((root) => {
    const { x = 0, y = 0 } = root.querySelector(".menu-row")?.getBoundingClientRect() ?? {};
    return { x: x + 20, y: y + 10 };
  });
  await page.mouse.move(row.x, row.y, { steps: 3 });
  await page.waitForTimeout(900);
  await tell("over a row");
  await page.keyboard.press("Escape");
  await ask({ word: "set", scope: "user", name: "windows.panel", value: { place: "top-left" } });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    document.body.innerHTML = '<p id="low">Low</p>';
    document
      .getElementById("low")
      ?.setAttribute("style", "position: fixed; right: 80px; bottom: 60px");
  });
  await comment(page, person, "#low");
  await ask({
    word: "set",
    scope: "user",
    name: "windows.panel",
    value: { place: "bottom-right" },
  });
  await page.waitForTimeout(500);
  await tell("before the press");
  await person.press("Show the place of comment 1");
  await page.waitForTimeout(2000);
  await tell("after the press");
  assert.match(all.join("\n"), / tip open Settings/);
  assert.match(all.join("\n"), /data-see-through= opacity 0\.25/);
});
