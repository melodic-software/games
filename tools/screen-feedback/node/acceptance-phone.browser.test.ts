import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { agentWith, runOn } from "./fixtures/acceptance.ts";
import { kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { noteRoots } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const ways = {
  "phone by touch": { width: 390, height: 844, isTouch: true },
  "narrow by mouse": { width: 390, height: 844, isTouch: false },
  "wide by touch": { width: 1280, height: 800, isTouch: true },
} as const;
const noteFocus = (root: ShadowRoot): void => {
  const noted: string[] = [];
  const begin = performance.now();
  Reflect.set(globalThis, "notedFocus", noted);
  const nameOf = (one: EventTarget | null): string =>
    one instanceof Element
      ? one.getAttribute("aria-label") || one.textContent?.trim().slice(0, 16) || one.localName
      : "nothing";
  for (const type of ["focusin", "focusout", "pointerdown", "pointerup", "click"]) {
    root.addEventListener(
      type,
      ({ target }) =>
        noted.push(`${Math.round(performance.now() - begin)} ${type} ${nameOf(target)}`),
      true,
    );
  }
};
for (const kind of kinds) {
  for (const [name, { width, height, isTouch }] of Object.entries(ways)) {
    test(`${kind}: one mark after the other, ${name}`, { timeout: 300_000 }, async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const { url, ask } = await serveWithTool(cleanUp);
      const agent = agentWith(ask as never);
      const browser =
        (await newProfile(kind, cleanUp)).browser() ?? assert.fail("There is no browser.");
      const profile = await browser.newContext({
        viewport: { width, height },
        hasTouch: isTouch,
        ...(isTouch && width === 390 && kind !== "firefox" && { isMobile: true }),
      });
      cleanUp.defer(() => profile.close());
      if (kind !== "chromium") {
        await noteRoots(profile);
      }
      const page = await profile.newPage();
      await page.goto(`${url}acceptance/plants`);
      const run = await runOn(page, `phone/${kind}-${name.replaceAll(" ", "-")}`, {
        isTouch,
        looks: false,
      });
      await page.waitForTimeout(900);
      const without: string[] = [];
      for (const [selector, pause] of [
        ["#bed-1 td:nth-child(2)", 0],
        ["#bed-2 td:nth-child(2)", 0],
        ["#bed-3 td:nth-child(2)", 1500],
        ["#new", 1500],
      ] as const) {
        await run.press("Point");
        await run.person.mayMark();
        await page.waitForTimeout(pause);
        await run.person.look(noteFocus);
        await run.hit(await run.on(selector));
        const seen: string[] = [];
        for (const wait of [300, 700, 2000]) {
          await page.waitForTimeout(wait);
          seen.push(
            await run.person.look((root) => {
              const one = root.activeElement;
              return one instanceof HTMLTextAreaElement ? "field" : (one?.localName ?? "nothing");
            }),
          );
        }
        const noted = await page.evaluate(() => Reflect.get(globalThis, "notedFocus") as string[]);
        await page.keyboard.type("Mend and dig");
        await page.waitForTimeout(500);
        await run.shot(`${selector} ${pause}`);
        const words = await run.person.look(
          (root) => root.querySelector<HTMLTextAreaElement>(".editor textarea, textarea")?.value,
        );
        t.diagnostic(
          `FOCUS ${kind} ${name} ${selector} after ${pause}: ${seen.join(" ")}, words "${words}", ${noted.join(" | ")}`,
        );
        if (seen.at(-1) !== "field") {
          without.push(selector);
        }
        if (await run.has("Send now")) {
          await run.press("Send now");
        }
        await agent.hears();
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForTimeout(600);
      }
      assert.deepEqual(without, [], "A person can write at once after each mark.");
    });
    test(`${kind}: a request is answered, ${name}`, { timeout: 300_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { url, ask } = await serveWithTool(cleanUp);
      const agent = agentWith(ask as never);
      const browser =
        (await newProfile(kind, cleanUp)).browser() ?? assert.fail("There is no browser.");
      const profile = await browser.newContext({
        viewport: { width, height },
        hasTouch: isTouch,
        ...(isTouch && width === 390 && kind !== "firefox" && { isMobile: true }),
      });
      cleanUp.defer(() => profile.close());
      if (kind !== "chromium") {
        await noteRoots(profile);
      }
      const page = await profile.newPage();
      await page.goto(`${url}acceptance/plants`);
      const run = await runOn(page, `phone/request-${kind}-${name.replaceAll(" ", "-")}`, {
        isTouch,
        looks: false,
      });
      await run.press("Point");
      await run.person.mayMark();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(900);
      const request = (example: string) =>
        agent.ask({
          word: "request",
          request: JSON.parse(
            readFileSync(
              join(
                import.meta.dirname,
                `../schemas/examples/feedback-request.${example}.example.json`,
              ),
              "utf8",
            ),
          ),
        } as never);
      const chosen = (): Promise<string[]> =>
        run.person.look((root) => [
          ...[...root.querySelectorAll("[role=radio][aria-checked=true], [aria-pressed=true]")]
            .filter((one) => one.checkVisibility())
            .map((one) => one.textContent?.trim() ?? ""),
          ...[...root.querySelectorAll<HTMLInputElement>("input:checked")].map(
            (one) => one.labels?.[0]?.textContent?.trim() || one.ariaLabel || one.value,
          ),
        ]);
      const focused = (): Promise<string> =>
        run.person.look((root) => root.activeElement?.localName ?? "nothing");
      await request("choose");
      await run.person.sees("Which layout");
      await run.press("Board");
      await page.waitForTimeout(600);
      await run.shot("an option is chosen");
      assert.ok(
        (await chosen()).some((one) => one.startsWith("Board")),
        "The option is chosen.",
      );
      await request("approve");
      await run.person.sees("Is it good to merge?");
      await run.press("Request changes");
      await page.waitForTimeout(600);
      const at = await focused();
      await page.keyboard.type("The title is too large");
      await run.shot("changes are asked for");
      run.note(`FOCUS after "Request changes": ${at}, chosen ${JSON.stringify(await chosen())}`);
      assert.ok(
        (await chosen()).some((one) => one.startsWith("Request changes")),
        "Changes.",
      );
    });
  }
}
