import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { asked, atRow, commentOnRow, request } from "./fixtures/asked.ts";
import { inBrowser, type Stage } from "./fixtures/callouts.ts";

type Person = Pick<Stage, "person">;

const boxes = ({ person }: Person) =>
  person.look((root) => {
    const boxOf = (one: Element | null | undefined) => {
      const { top = 0, bottom = 0, left = 0, height = 0 } = one?.getBoundingClientRect() ?? {};
      return { top, bottom, left, height };
    };
    const keyNamed = (words: string): Element | undefined =>
      [...root.querySelectorAll(".request :is(button, label)")].find(
        (one) => one.checkVisibility() && one.textContent?.includes(words),
      );
    const names = ["Before", "Approve", "Request changes", "Details"];
    return {
      panel: boxOf(root.querySelector(".desk")),
      hint: boxOf(root.querySelector(".request .told")),
      keys: names.map((name) => boxOf(keyNamed(name))),
    };
  });

const unseen = ({ person }: Person, wanted: readonly string[]): Promise<string[]> =>
  person
    .look((root) =>
      [...root.querySelectorAll(".desk :is(button, a, label, h2, h3, textarea)")].flatMap((one) => {
        const { x, y, width, height } = one.getBoundingClientRect();
        const ends = [y + 2, y + height - 2].map((down) =>
          root.elementFromPoint(x + width / 2, down),
        );
        const isSeen = width > 1 && ends.every((seen) => seen && one.contains(seen));
        return isSeen ? [one.ariaLabel ?? one.textContent ?? ""] : [];
      }),
    )
    .then((seen) => wanted.filter((words) => !seen.some((one) => one.startsWith(words))));

suite("the panel while a request is open", { concurrency: 3 }, () => {
  test("it is as high as the question, and a hint moves nothing in it", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person, page } = stage;
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const before = await boxes(stage);
    assert.ok(before.panel.height < 140, `${before.panel.height} pixels high`);
    await person.pressSlowly("Approve");
    await person.sees('Goes out with "Send": "Approve".');
    const { panel, hint, keys } = await boxes(stage);
    assert.deepEqual(panel, before.panel);
    assert.ok(hint.height > 0 && hint.bottom < panel.top, "the hint stands above the panel");
    const [lever, approve, changes] = keys.map(({ top, bottom }) => (top + bottom) / 2);
    assert.ok(approve === changes && Math.abs(Number(lever) - Number(approve)) < 4, "one row");
  });

  for (const round of Array.from({ length: 24 }, (_, index) => index)) {
    test(
      `it stays small after sending, until the person opens it ${round}`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const stage = await asked(cleanUp, "approve", atRow);
        const { person, page } = stage;
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await person.look((root) => {
          const seen: string[] = [];
          Object.assign(root.host, { seen });
          const tell = (words: string): void =>
            void seen.push(`${Math.round(performance.now())} ${words}`);
          const nameOf = (one: EventTarget | null | undefined): string =>
            one instanceof HTMLElement
              ? `${one.localName}.${one.className}:${one.textContent.slice(0, 20)}`
              : String(one);
          for (const type of ["pointerdown", "pointerup", "click", "pointercancel"]) {
            root.addEventListener(
              type,
              (event) => tell(`${type} ${nameOf(event.composedPath()[0])}`),
              true,
            );
          }
          const panel = root.querySelector<HTMLElement>(".desk.panel");
          new MutationObserver((all) => {
            for (const one of all) {
              const now = one.attributeName
                ? (one.target as HTMLElement).getAttribute(one.attributeName)
                : "";
              tell(
                `${one.type} ${(one.target as HTMLElement).className} ${one.attributeName ?? ""} ${now} +${[...one.addedNodes].map(nameOf)} -${[...one.removedNodes].map(nameOf)}`,
              );
            }
          }).observe(panel ?? root, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["data-small", "hidden", "aria-expanded", "data-folded"],
          });
          panel &&
            new ResizeObserver(() =>
              tell(`height ${panel.offsetHeight} top ${panel.offsetTop}`),
            ).observe(panel);
        });
        await person.pressSlowly("Approve");
        await person.pressSlowly("Send");
        await person.sees("Sent. Thank you.");
        const sent = await boxes(stage);
        assert.ok(sent.panel.height < 140, `${sent.panel.height} pixels high`);
        assert.deepEqual(await unseen(stage, ["Sent. Thank you.", "Withdraw my answers"]), []);
        await person.seesNoKey("Send all");

        await person.pressSlowly("Details");
        const missing = await unseen(stage, ["The new start screen", "Ask a question"]);
        if (missing.length > 0) {
          const at = await person.look((root) => {
            const { seen = [] } = root.host as HTMLElement & { seen?: string[] };
            return [performance.now(), ...seen.slice(-30)]
              .map((one) => String(one).slice(0, 110))
              .join(" # ")
              .match(/.{1,220}/g)
              ?.slice(-10)
              .join("\n");
          });
          throw new Error(`PROBE ${round} ${at}`);
        }
        assert.deepEqual(missing, []);
        await person.seesNoKey("Skip");
        await person.seesNoKey("Back");
        await person.pressSlowly("Details");

        await commentOnRow(stage, "Too dark");
        await person.press("Send all");
        await person.seesNoKey("Send all");
      },
    );
  }

  test("details open at 200 % and hide neither question nor options", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "choose", {}, { width: 640, height: 400 });
    const always = ["Which layout", "Table", "Cards", "Board", "Details", "Next"];
    assert.deepEqual(await unseen(stage, always), []);
    await stage.person.press("Details");
    assert.deepEqual(await unseen(stage, [...always, "Settings", "Place"]), []);
  });

  test(
    "at 200 % a field that is asked for is whole, also after an older request",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await asked(cleanUp, "choose", {}, { width: 640, height: 400 });
      const { person, page, ask } = stage;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await person.press("Cards");
      await ask({ word: "request", request: request("guide") });
      await person.sees("Join a table");
      await person.pressSlowly("Could not");
      await person.pressSlowly("Next");
      await person.sees('"Could not" needs a few words');
      const wanted = [
        "In your own words",
        "Join a table",
        "Done",
        "Could not",
        "Open the page",
        "Next",
      ];
      assert.deepEqual(await unseen(stage, wanted), []);
      await page.keyboard.type("The link was old");
      assert.deepEqual(await unseen(stage, wanted), []);
    },
  );

  test("at the top, details and hint open downwards", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    const { person } = stage;
    await person.press("Details");
    await person.press("Place");
    await person.press("Top right");
    await person.press("Approve");
    const open = await boxes(stage);
    assert.ok(open.hint.top > open.panel.bottom, "the hint stands below the panel");
    await person.press("Details");
    const closed = await boxes(stage);
    assert.deepEqual(closed.keys.at(-1), open.keys.at(-1), "the key that was pressed stays");
    assert.ok(closed.panel.height < open.panel.height);
  });

  test("a comment is written while the question stays in view", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const stage = await asked(cleanUp, "approve", atRow);
    await commentOnRow(stage, "Too dark");
    assert.deepEqual(await unseen(stage, ["Is it good", "Approve", "Comment", "Send"]), []);
  });
});
