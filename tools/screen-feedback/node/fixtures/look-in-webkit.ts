import assert from "node:assert/strict";
import { test } from "node:test";

import { goodTag, serveHosted } from "./hosted-site.ts";
import { newProfile } from "./ordinary-browsers.ts";
import { personAt } from "./person.ts";

for (const way of ["plain", "theme", "held", "clicked"]) {
  test(`measure ${way}`, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const site = await serveHosted(cleanUp, goodTag);
    const profile = await newProfile("webkit", cleanUp);
    const page = await profile.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error.stack ?? error)));
    page.on("console", (line) => errors.push(line.text()));
    await page.goto(`${site.url}/page`);
    const person = await personAt(page);
    await person.press("Feedback");
    await page.waitForTimeout(1000);
    await person.press("Themes");
    await person.sees("Contrast");
    if (way !== "plain") {
      await person.pressByKeyboard("Use the theme Light");
      await person.sees("Hold X: Neutral");
    }
    if (way === "held") {
      await page.keyboard.down("x");
      await page.waitForTimeout(300);
      await page.keyboard.up("x");
      await page.waitForTimeout(300);
    }
    await person.look((root) => {
      const heard: string[] = [];
      Reflect.set(globalThis, "heardByLook", heard);
      for (const type of ["keydown", "keypress", "keyup", "click", "focusin", "focusout"]) {
        root.addEventListener(
          type,
          (event) => {
            const { target, isTrusted, defaultPrevented } = event;
            const name = target instanceof Element ? target.textContent.slice(0, 12) : "";
            heard.push([type, name, isTrusted, defaultPrevented].join(" "));
          },
          { capture: true },
        );
      }
    });
    if (way === "clicked") {
      await person.press("Edit look");
    } else {
      await person.pressByKeyboard("Edit look");
    }
    await page.waitForTimeout(500);
    const seen = await person.look((root) => ({
      heard: Reflect.get(globalThis, "heardByLook"),
      focus: root.activeElement?.textContent.slice(0, 12),
      open: [...root.querySelectorAll(".themes-keys [aria-expanded]")].map(
        (one) => one.ariaExpanded,
      ),
      hidden: [...root.querySelectorAll<HTMLElement>(".settings-list")].map((one) => one.hidden),
    }));
    process.stdout.write(`MEASURED ${way} ${JSON.stringify({ seen, errors })}\n`);
    assert.equal(way.length > 0, true);
  });
}
