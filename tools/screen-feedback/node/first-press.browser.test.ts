import assert from "node:assert/strict";
import { test } from "node:test";

import { changedRequest } from "../core/fixtures/changed-request.ts";
import { goodTag, serveHosted, toolStands } from "./fixtures/hosted-site.ts";
import { newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { personAt } from "./fixtures/person.ts";

const files = 'data-request="/visit.json" data-callouts="callouts.json" data-version';
const tag = goodTag.replace("data-version", files);
const {
  steps: [first],
} = changedRequest("guide", {});
const beside = {
  "/visit.json": JSON.stringify(changedRequest("guide", { steps: [first] })),
  "/callouts.json": JSON.stringify([{ selector: "#save", text: "This keeps the parcels" }]),
};

for (const round of Array.from({ length: 30 }, (_, index) => index)) {
  test(`the first press counts ${round}`, {
    skip: whyNot("firefox"),
    timeout: 60_000,
  }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { url } = await serveHosted(cleanUp, tag, beside);
    const page = await (await newProfile("firefox", cleanUp)).newPage();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`${url}/page`);
    await toolStands(page);
    const person = await personAt(page);
    await person.sees("Join a table");
    await person.sees("This keeps the parcels");
    await person.look((root) => {
      const seen: string[] = [];
      Object.assign(globalThis, { seen });
      const tell = (words: string): void =>
        void seen.push(`${Math.round(performance.now())} ${words}`);
      const nameOf = (one: unknown): string =>
        one instanceof Element
          ? `${one.localName}.${one.getAttribute("class")}:${one.textContent.slice(0, 30)}`
          : String(one);
      const placeOf = (event: Event): string =>
        event instanceof MouseEvent ? `${event.clientX},${event.clientY}` : "";
      for (const type of ["pointerdown", "pointerup", "click", "change"]) {
        const hear = (event: Event): void =>
          tell(`${type} ${nameOf(event.composedPath()[0])} ${placeOf(event)}`);
        root.addEventListener(type, hear, true);
      }
      new MutationObserver((all) => {
        for (const { target, addedNodes, removedNodes } of all) {
          const [added, removed] = [[...addedNodes].map(nameOf), [...removedNodes].map(nameOf)];
          tell(`${nameOf(target)} +${added.join()} -${removed.join()}`);
        }
      }).observe(root, { subtree: true, childList: true });
      let last = "";
      const watch = (): void => {
        const key = [...root.querySelectorAll("label")].find((one) =>
          one.textContent.includes("Done"),
        );
        const { x = 0, y = 0, width = 0 } = key?.getBoundingClientRect() ?? {};
        const now = `Done at ${x},${y} wide ${width} ${key?.querySelector("input")?.checked}`;
        if (now !== last) {
          last = now;
          tell(now);
        }
        requestAnimationFrame(watch);
      };
      watch();
    });
    await person.pressSlowly("Done");
    const isChosen = await person.look(
      (root) => root.querySelector<HTMLInputElement>(".choices input")?.checked,
    );
    const { seen } = await page.evaluate(() => globalThis as unknown as { seen: string[] });
    assert.equal(isChosen, true, seen.join("\n"));
  });
}
