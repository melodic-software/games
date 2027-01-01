import assert from "node:assert/strict";
import { test } from "node:test";

import { serveHosted } from "./fixtures/hosted-site.ts";
import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots, personAt } from "./fixtures/person.ts";

for (const kind of ["chromium", "webkit"] as const) {
  for (const y of [490, 520, 560]) {
    test(`${kind} ${y}`, { timeout: 90_000 }, async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const { url } = await serveHosted(cleanUp);
      const browser = (await newProfile(kind, cleanUp)).browser();
      assert.ok(browser);
      const profile = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      cleanUp.defer(() => profile.close());
      if (kind !== "chromium") {
        await noteRoots(profile);
      }
      await profile.addInitScript(() => {
        const notes: string[] = [];
        Reflect.set(globalThis, "touchNotes", notes);
        for (const type of [
          "pointerdown",
          "pointerup",
          "touchend",
          "mousedown",
          "mouseup",
          "click",
        ]) {
          addEventListener(
            type,
            (event) => {
              if (!event.isTrusted) {
                return;
              }
              const over =
                event.target instanceof Element
                  ? event.target.tagName +
                    (event.target.hasAttribute("data-screen-feedback") ? " tool" : "")
                  : "?";
              const at = notes.push("") - 1;
              setTimeout(() => {
                notes[at] =
                  `${Math.round(event.timeStamp)} ${type} on ${over}${event.defaultPrevented ? " prevented" : ""}`;
              });
            },
            true,
          );
        }
      });
      const page = await profile.newPage();
      await page.goto(`${url}/page`);
      await page.evaluate(() => {
        const wide = document.createElement("meta");
        wide.name = "viewport";
        wide.content = "width=device-width";
        document.head.append(wide);
      });
      const person = await personAt(page);
      await person.press("Feedback");
      await page.waitForTimeout(1500);
      await person.press("Point");
      await person.mayMark();
      await person.look((root) => {
        const notes = Reflect.get(globalThis, "touchNotes") as string[];
        notes.length = 0;
        for (const type of ["focus", "blur"]) {
          root.addEventListener(
            type,
            ({ target, timeStamp }) => {
              const one = target as Element;
              notes.push(
                `${Math.round(timeStamp)} ${type} ${one.tagName} ${one.getAttribute("class")}`,
              );
            },
            true,
          );
        }
      });
      await page.touchscreen.tap(195, y);
      await page.waitForTimeout(1500);
      await page.keyboard.type("Mend and dig");
      await page.waitForTimeout(300);
      const seen = await person.look((root) => ({
        notes: Reflect.get(globalThis, "touchNotes") as string[],
        wide: innerWidth,
        under: [490, 520, 560, 640].map((at) =>
          root.elementFromPoint(195, at)?.outerHTML.slice(0, 50),
        ),
        words: [...root.querySelectorAll("textarea")].map(({ value }) => value),
        active: root.activeElement?.getAttribute("class"),
      }));
      t.diagnostic(`MEASURED ${kind} y=${y} ${JSON.stringify(seen)}`);
      assert.ok(seen.notes.length > 0);
    });
  }
}
