import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import type { Position } from "../core/docking.ts";
import { type Box, isTouching } from "../core/shapes.ts";
import { firstQuestion, request } from "./fixtures/asked.ts";
import { about, stageAt } from "./fixtures/callouts.ts";
import type { Loop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser, stageWith } from "./fixtures/stage.ts";
import { lastValue, valueAtLast } from "./fixtures/value-at-last.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

const atSave = { "steps[0].target.selector": "#save" };
const largeRoom = { width: 1280, height: 800 };
const smallRoom = { width: 640, height: 400 };
const longName = "Water the lavender in the long bed by the door before noon";

async function sendOne(page: Page, person: Person, selector: string): Promise<void> {
  await pointAt(page, person, selector);
  await person.write("Wider");
  await page.keyboard.press("Control+Enter");
  await person.seesNoLonger("Send now");
}
async function reply(ask: Loop["ask"], status: "in-progress" | "question"): Promise<void> {
  for (const { id } of (await ask({ word: "listen" })).batches) {
    await ask({ word: "ack", batch: id });
  }
  await ask({ word: "reply", replies: [{ comment: "c1", status, text: "How wide?" }] });
}
async function detachConversation(person: Person): Promise<void> {
  await person.press("1");
  await person.press("Detach Conversation");
  await person.seesKey("In the panel");
}

interface Head {
  readonly title: string;
  readonly isCut: boolean;
  readonly rowsOfKeys: number;
  readonly under: readonly string[];
}
const headOf = (person: Person): Promise<Head> =>
  person.look((root) => {
    const head = root.querySelector(".editor.own-window > header");
    const title = head?.querySelector("h2");
    const boxesOf = (one: Element): DOMRect[] => {
      const range = document.createRange();
      range.selectNodeContents(one);
      return [...range.getClientRects()];
    };
    const words = [...(head?.querySelectorAll(".name > div > *") ?? [])].flatMap(boxesOf);
    const isOver = (key: DOMRect): boolean =>
      words.some(
        ({ left, top, right, bottom }) =>
          left < key.right && right > key.left && top < key.bottom && bottom > key.top,
      );
    const keys = [...(head?.querySelectorAll<HTMLElement>("button") ?? [])].filter((key) =>
      key.checkVisibility(),
    );
    return {
      title: title?.textContent ?? "",
      isCut: title ? title.scrollWidth > title.clientWidth : true,
      rowsOfKeys: new Set(keys.map((key) => key.getBoundingClientRect().top)).size,
      under: keys
        .filter((key) => isOver(key.getBoundingClientRect()))
        .map((key) => key.ariaLabel ?? ""),
    };
  });
type Name = "panel" | "files" | "conversation";
const selectors: Readonly<Record<Name, string>> = {
  panel: ".desk",
  files: ".files-window",
  conversation: ".editor",
};
const boxOf = (person: Person, name: Name | "landing"): Promise<Box> =>
  person.look(
    (root, selector) => {
      const box = root.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
      const [x, y] = [Math.round(box.x), Math.round(box.y)];
      return { x, y, width: Math.round(box.width), height: Math.round(box.height) };
    },
    name === "landing" ? ".docking-signs[data-on] .landing:not([hidden])" : selectors[name],
  );
const coveredCallouts = (person: Person): Promise<string[]> =>
  person.look((root) => {
    const inSight = (selector: string): HTMLElement[] =>
      [...root.querySelectorAll<HTMLElement>(selector)].filter((one) =>
        one.checkVisibility({ visibilityProperty: true }),
      );
    const windows = inSight(".desk, .own-window").map((one) => one.getBoundingClientRect());
    return inSight(".callout, .callout-badge, .callouts-more")
      .filter((one) => {
        const { left, right, top, bottom } = one.getBoundingClientRect();
        return windows.some(
          (by) => left < by.right && right > by.left && top < by.bottom && bottom > by.top,
        );
      })
      .map(({ className }) => className);
  });
const positionOf = (person: Person, name: Name): Promise<string> =>
  person.look(
    (root, selector) => root.querySelector<HTMLElement>(selector)?.dataset.position ?? "",
    selectors[name],
  );
const placeOf = (person: Person): Promise<string> =>
  person.look((root) => {
    const window = root.querySelector(".editor.own-window");
    const { x = 0, y = 0 } = window?.getBoundingClientRect() ?? {};
    return `${Math.round(x)},${Math.round(y)}`;
  });

const ringOf = (person: Person) =>
  person.look((root) => {
    const field = root.activeElement;
    const box = field?.getBoundingClientRect() ?? new DOMRect();
    const { outlineWidth, outlineOffset } = getComputedStyle(field ?? root.host);
    const reach = Number.parseFloat(outlineWidth) + Number.parseFloat(outlineOffset);
    let cut = 0;
    for (let one = field?.parentElement; one; one = one.parentElement) {
      if (getComputedStyle(one).overflowY !== "visible") {
        const [edge, x, y] = [one.getBoundingClientRect(), one.clientLeft, one.clientTop];
        const { offsetWidth, offsetHeight } = one as HTMLElement;
        const [xAfter, yAfter] = [
          offsetWidth - x - one.clientWidth,
          offsetHeight - y - one.clientHeight,
        ];
        cut = Math.max(
          cut,
          edge.left + x - (box.left - reach),
          edge.top + y - (box.top - reach),
          box.right + reach - (edge.right - xAfter),
          box.bottom + reach - (edge.bottom - yAfter),
        );
      }
    }
    return { name: field?.tagName ?? "", hasRing: reach > 0, cut: Math.round(cut) };
  });

interface Reach {
  readonly covered: readonly string[];
  readonly gripAt?: { readonly x: number; readonly y: number };
}
const reachOf = (person: Person, name: Name, keys = "button"): Promise<Reach> =>
  person.look(
    (root, [selector, keysOf]) => {
      const window = root.querySelector(selector);
      const isHit = (one: Element, x: number, y: number): boolean => {
        const front = root.elementFromPoint(x, y);
        return front !== null && (one.contains(front) || front.contains(one));
      };
      const {
        left = 0,
        top = 0,
        width = 0,
        height = 0,
      } = window?.querySelector(".grip")?.getBoundingClientRect() ?? {};
      const y = top + height / 2;
      const free = Array.from({ length: Math.floor(width) }, (_, at) => left + at).filter(
        (x) => window && root.elementFromPoint(x, y)?.closest(".grip") && isHit(window, x, y),
      );
      const middle = free[Math.floor(free.length / 2)];
      return {
        covered: [...(window?.querySelectorAll<HTMLElement>(keysOf) ?? [])]
          .filter((key) => key.checkVisibility())
          .filter((key) => {
            const box = key.getBoundingClientRect();
            return window && !isHit(window, box.left + box.width / 2, box.top + box.height / 2);
          })
          .map((key) => key.ariaLabel ?? key.textContent),
        ...(middle !== undefined && free.length >= 24 && { gripAt: { x: middle, y } }),
      };
    },
    [selectors[name], keys] as const,
  );
const coveredInHeads = async (person: Person): Promise<readonly string[]> => {
  const inHead = ":scope > header button";
  const heads = [reachOf(person, "panel", inHead), reachOf(person, "files", inHead)];
  return (await Promise.all(heads)).flatMap(({ covered }) => covered);
};
async function bringToFront(page: Page, person: Person, name: Name): Promise<void> {
  const { gripAt } = await reachOf(person, name);
  assert.ok(gripAt, `the head of ${name} can be pressed`);
  await page.mouse.click(gripAt.x, gripAt.y);
  const { covered } = await reachOf(person, name);
  assert.deepEqual(covered, [], `${name} comes to the front`);
}

const placeWindow = (ask: Loop["ask"], name: Name, position: Position): Promise<unknown> =>
  ask({
    word: "set",
    scope: "user",
    name: `windows.${name}`,
    value: { position, ...(name === "panel" && { isCollapsed: false }) },
  });
async function openThree(cleanUp: AsyncDisposableStack, size = largeRoom) {
  const stage = await stageAt(cleanUp, "/page", size);
  const { page, person, ask } = stage;
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await sendOne(page, person, "#save");
  await reply(ask, "question");
  await person.sees("How wide?");
  await person.press("1");
  await person.seesKey("Detach Conversation");
  return stage;
}
const brokenWords = (person: Person): Promise<(string | null)[]> =>
  person.look((root) =>
    [...root.querySelectorAll(".position > span")]
      .filter((one) => one.getClientRects().length > 0)
      .filter((one) => {
        const words = document.createRange();
        words.selectNodeContents(one);
        return words.getClientRects().length > 1;
      })
      .map((one) => one.textContent),
  );
const openPositions = (person: Person, name: Name): Promise<void> =>
  person.click(`${selectors[name]} .position-key`);
const offPositions = (person: Person): Promise<string[]> =>
  person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".position[aria-disabled=true]")]
      .filter((one) => `Taken: ${one.textContent}` === (one.ariaDescription || one.title))
      .map((one) => `${one.ariaLabel} Taken: ${one.textContent}`),
  );
async function pull(page: Page, person: Person, name: Name, to: Pick<Box, "x" | "y">) {
  const { gripAt } = await reachOf(person, name);
  assert.ok(gripAt, `the head of ${name} can be pressed`);
  await page.mouse.move(gripAt.x, gripAt.y);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y - 40, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
}

suite("windows of their own", { concurrency: 4 }, () => {
  for (const [size, panelPositions] of [
    [largeRoom, ["right", "left", "bottom"]],
    [smallRoom, ["right", "left"]],
  ] as const) {
    test(
      `beside a panel at a whole side, never on top of it, at ${size.width} px`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const { person, ask } = await openThree(cleanUp, size);
        const stands = async (name: Name, position: Position) => {
          const [panel, own] = [await boxOf(person, "panel"), await boxOf(person, name)];
          const isInRoom =
            own.x >= 0 &&
            own.y >= 0 &&
            own.x + own.width <= size.width &&
            own.y + own.height <= size.height;
          const isThere = (await positionOf(person, name)) === position && own.width > 100;
          return { isThere, isInRoom, isOnPanel: isTouching(panel, own) };
        };
        const beside = { isThere: true, isInRoom: true, isOnPanel: false };
        for (const panelAt of panelPositions) {
          await placeWindow(ask, "panel", panelAt);
          for (const [files, conversation] of [
            ["bottom-right", "top-left"],
            ["bottom-left", "top-right"],
          ] as const) {
            await placeWindow(ask, "files", files);
            await placeWindow(ask, "conversation", conversation);
            for (const [name, position] of [
              ["files", files],
              ["conversation", conversation],
            ] as const) {
              const now = await valueAtLast(() => stands(name, position), beside);
              assert.deepEqual(now, beside, `${name} ${position}, panel ${panelAt}`);
            }
          }
        }
      },
    );
  }

  test("a drag shows where beside the panel it lands, and there it lands", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await openThree(cleanUp);
    await placeWindow(ask, "panel", "right");
    await person.press("Detach Files");
    await person.seesKey("In the panel");
    const edge = (await boxOf(person, "panel")).x;
    for (const isAtRight of [false, true]) {
      const { width } = await boxOf(person, "files");
      const handAt = isAtRight ? edge - width / 2 - 20 : width / 2 + 20;
      await pull(page, person, "files", { x: handAt, y: 40 });
      await page.waitForTimeout(300);
      const landing = await boxOf(person, "landing");
      await page.mouse.up();
      const wanted = isAtRight ? "top-right" : "top-left";
      await valueAtLast(() => positionOf(person, "files"), wanted);
      assert.deepEqual(await valueAtLast(() => boxOf(person, "files"), landing), landing);
    }
  });

  test("its head has no arrow that does nothing", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, ask } = await openThree(cleanUp);
    await placeWindow(ask, "panel", "right");
    const arrows = (): Promise<string[]> =>
      person.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".pane-collapse")]
          .filter((key) => key.checkVisibility())
          .map((key) => key.ariaLabel ?? ""),
      );
    const inPanel = ["Collapse Comments", "Collapse Conversation", "Collapse Files"];
    assert.deepEqual(await valueAtLast(arrows, inPanel), inPanel);
    await person.press("Detach Files");
    await person.press("Detach Conversation");
    const outside = ["Collapse Comments"];
    assert.deepEqual(await valueAtLast(arrows, outside), outside);
    const isEdgeSeen = (): Promise<boolean> =>
      person.look((root) =>
        [...root.querySelectorAll(".pane-edge")].some((edge) => edge.checkVisibility()),
      );
    assert.equal(await isEdgeSeen(), false, "one part alone in the panel has no edge to pull");
    await person.click(".files-window [aria-label='In the panel']");
    await person.click(".editor [aria-label='In the panel']");
    assert.deepEqual(await valueAtLast(arrows, inPanel), inPanel);
  });

  for (const position of ["left", "right"] as const) {
    test(`all parts begin at the common edge, panel at the ${position}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageAt(cleanUp, "/page", largeRoom);
      await sendOne(page, person, "#save");
      await placeWindow(ask, "panel", position);
      await person.seesKey("Collapse Files");
      const lines = (): Promise<[string, number][]> =>
        person.look((root) =>
          [...root.querySelectorAll(".pane")].flatMap((pane) => {
            const title = [...pane.querySelectorAll("h2")].find((one) => one.checkVisibility());
            const { left = 0 } = title?.closest(".desk")?.getBoundingClientRect() ?? {};
            const drawn = [...pane.querySelectorAll("svg, h2")]
              .filter((one) => one.checkVisibility())
              .map((one) => {
                const inside = document.createRange();
                inside.selectNodeContents(one);
                return inside.getBoundingClientRect().left - left;
              });
            return title ? [[title.textContent, Math.min(...drawn)] as [string, number]] : [];
          }),
        );
      const apart = async (): Promise<[string, number][]> => {
        const all = await lines();
        const [[, first] = ["", 0]] = all;
        return all.map(([title, left]) => [title, Math.trunc((left - first) / 3)]);
      };
      const wanted: [string, number][] = [
        ["Comments (1)", 0],
        ["Conversation", 0],
        ["Files (0)", 0],
      ];
      assert.deepEqual(await valueAtLast(apart, wanted), wanted);
    });
  }

  test(
    "with large text it leaves a request, a callout and the files clear",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const stage = await stageAt(cleanUp, "/page", largeRoom);
      const { page, person, ask, showCallouts } = stage;
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await ask({ word: "set", scope: "user", name: "textSize", value: 160 });
      await sendOne(page, person, "#save");
      await reply(ask, "question");
      await person.sees("How wide?");
      await placeWindow(ask, "files", "bottom-left");
      await detachConversation(person);
      const covered = (): Promise<string[]> =>
        person.look((root) => {
          const own = root.querySelector(".editor")?.getBoundingClientRect() ?? new DOMRect();
          return [".desk", ".files-window", ".callout"].filter((selector) => {
            const box = root.querySelector(selector)?.getBoundingClientRect();
            return (
              box &&
              box.left < own.right &&
              box.right > own.left &&
              box.top < own.bottom &&
              box.bottom > own.top
            );
          });
        });
      const isReadable = async (): Promise<boolean> => {
        const { x, y, width, height } = await boxOf(person, "conversation");
        return x >= 0 && y >= 0 && x + width <= 1280 && y + height <= 800 && height > 280;
      };
      assert.deepEqual(await valueAtLast(covered, []), [], "the panel");
      await showCallouts(about("#save", "This button is wider now"));
      await person.sees("This button is wider now");
      assert.deepEqual(await valueAtLast(covered, []), [], "the panel and a callout");
      assert.equal(await isReadable(), true);
      const wholeRing = { name: "TEXTAREA", hasRing: true, cut: 0 };
      assert.deepEqual(await valueAtLast(() => ringOf(person), wholeRing), wholeRing);
      await ask({ word: "request", request: request("approve", atSave) });
      await person.sees(firstQuestion(request("approve")));
      await person.seesKey("Approve");
      assert.deepEqual(await valueAtLast(covered, []), [], "a request and a callout");
      assert.deepEqual(await valueAtLast(() => ringOf(person), wholeRing), wholeRing);
      assert.equal(await isReadable(), true);
      assert.deepEqual((await reachOf(person, "panel")).covered, []);
    },
  );

  test(
    "the ring around the field is whole in the panel, also with large text",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, ask } = await openThree(cleanUp);
      const wholeRing = { name: "TEXTAREA", hasRing: true, cut: 0 };
      for (const textSize of [100, 160]) {
        await ask({ word: "set", scope: "user", name: "textSize", value: textSize });
        for (const position of ["bottom-right", "right", "bottom"] as const) {
          await placeWindow(ask, "panel", position);
          await valueAtLast(() => positionOf(person, "panel"), position);
          const ring = await valueAtLast(() => ringOf(person), wholeRing);
          assert.deepEqual(ring, wholeRing, `${position}, ${textSize} %`);
        }
      }
    },
  );

  test("the ring around a key at the left edge is whole", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageAt(cleanUp, "/page", largeRoom);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const wholeRing = { name: "BUTTON", hasRing: true, cut: 0 };
    const seesWholeRing = async (key: string): Promise<void> => {
      await person.goToKey(key);
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      assert.ok((await person.focused()).startsWith(key));
      assert.deepEqual(await valueAtLast(() => ringOf(person), wholeRing), wholeRing, key);
    };
    await pointAt(page, person, "#save");
    await seesWholeRing("Suggest edit");
    await person.goToKey("Comment");
    await person.write("Wider");
    await page.keyboard.press("Escape");
    await person.press("1");
    await person.goToKey("Comment");
    await page.keyboard.press("Control+Enter");
    await person.seesNoLonger("Send now");
    await reply(ask, "question");
    await person.press("1");
    await seesWholeRing("Hide this mark");
    await person.press("Detach Conversation");
    await person.seesKey("In the panel");
    await seesWholeRing("Hide this mark");
  });

  test("every ring is whole, wherever the keyboard goes", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await openThree(cleanUp);
    const faults = async (): Promise<string[]> => {
      const all = new Map<string, number>();
      await person.goToKey("Collapse");
      await page.keyboard.press("Shift+Tab");
      for (let stop = 0; stop < 60; stop += 1) {
        await page.keyboard.press("Tab");
        const name = await person.focused();
        if (all.has(name)) {
          break;
        }
        all.set(name, await lastValue(async () => (await ringOf(person)).cut, 0));
      }
      assert.ok(all.size > 10, [...all.keys()].join());
      return [...all].flatMap(([name, cut]) => (cut > 0 ? [`${name}: ${cut}`] : []));
    };
    for (const position of ["bottom-right", "right"] as const) {
      await placeWindow(ask, "panel", position);
      await valueAtLast(() => positionOf(person, "panel"), position);
      assert.deepEqual(await faults(), [], position);
    }
    await person.press("Detach Conversation");
    await person.seesKey("In the panel");
    assert.deepEqual(await faults(), [], "in its own window");
  });

  for (const [name, size, isOwnWindow, isPhone] of [
    ["a phone", { width: 390, height: 844 }, false, true],
    ["a small room", smallRoom, true],
    ["a large room", largeRoom, true],
    ["the panel of a large room", largeRoom, false],
  ] as const) {
    test(`the last message stands beside its reply in ${name}`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageAt(cleanUp, "/page", size);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await sendOne(page, person, "#save");
      await reply(ask, "question");
      for (const text of ["Or as wide as the field?", "I can also make it taller.", "How tall?"]) {
        await ask({ word: "reply", replies: [{ comment: "c1", status: "question", text }] });
      }
      if (isPhone) {
        await person.press("Expand");
      }
      await person.press("1");
      if (isOwnWindow) {
        await person.press("Detach Conversation");
        await person.seesKey("In the panel");
      }
      await person.sees("How tall?");
      const notWhole = (): Promise<string[]> =>
        person.look((root) => {
          const last = [...root.querySelectorAll(".editor .said li > p")].at(-1);
          const field = root.querySelector(".editor textarea");
          return [last, field].flatMap((one) => {
            const box = one?.getBoundingClientRect() ?? new DOMRect();
            const isIn = (holder: Element): boolean => {
              const { top, bottom } = holder.getBoundingClientRect();
              return box.top >= top - 1 && box.bottom <= bottom + 1;
            };
            const holders: Element[] = [];
            for (let at = one?.parentElement; at; at = at.parentElement) {
              holders.push(at);
            }
            const clipping = holders.filter((at) => {
              const { display, overflowY } = getComputedStyle(at);
              return display !== "contents" && overflowY !== "visible";
            });
            const isSeen = box.height > 0 && clipping.every(isIn);
            return isSeen ? [] : [one?.textContent || one?.localName || "nothing"];
          });
        });
      assert.deepEqual(await valueAtLast(notWhole, []), [], "before a word is written");
      await person.click(".editor textarea");
      await page.keyboard.type("Two beds wide");
      await page.waitForTimeout(300);
      assert.deepEqual(await valueAtLast(notWhole, []), [], "while the reply is written");
      if (isOwnWindow) {
        await ask({ word: "request", request: request("approve", atSave) });
        await person.sees(firstQuestion(request("approve")));
        await person.pressSlowly("Request changes");
        await person.sees("needs a few words");
        assert.deepEqual(await valueAtLast(notWhole, []), [], "beside the hint of a request");
      }
    });
  }

  test("older messages stay where they are read while a reply comes", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageAt(cleanUp, "/page", { width: 390, height: 844 });
    await sendOne(page, person, "#save");
    await reply(ask, "question");
    for (const text of ["Or as wide as the field?", "I can also make it taller.", "How tall?"]) {
      await ask({ word: "reply", replies: [{ comment: "c1", status: "question", text }] });
    }
    await person.press("Expand");
    await person.press("1");
    await person.sees("How tall?");
    await person.look((root) => root.querySelector(".talk")?.scrollTo(0, -10_000));
    const firstAt = (): Promise<number> =>
      person.look((root) =>
        Math.round(root.querySelector(".talk .said > li")?.getBoundingClientRect().top ?? 0),
      );
    const before = await firstAt();
    const text = "Or leave it as it is?";
    await ask({ word: "reply", replies: [{ comment: "c1", status: "question", text }] });
    await person.sees(text);
    await page.waitForTimeout(300);
    assert.equal(await valueAtLast(firstAt, before), before);
  });

  test(
    "in a small room what a request asks for covers no key of the conversation",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageAt(cleanUp, "/page", smallRoom);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await sendOne(page, person, "#save");
      await reply(ask, "question");
      await detachConversation(person);
      await ask({ word: "request", request: request("approve", atSave) });
      await person.sees(firstQuestion(request("approve")));
      await person.pressSlowly("Request changes");
      await person.sees("needs a few words");
      const covered = (): Promise<string[]> =>
        person.look((root) =>
          [...root.querySelectorAll<HTMLElement>(".editor footer button")]
            .filter((key) => key.checkVisibility())
            .filter((key) => {
              const { left, top, width, height } = key.getBoundingClientRect();
              const at = root.elementFromPoint(left + width / 2, top + height / 2);
              return !key.contains(at);
            })
            .map((key) => key.textContent),
        );
      assert.deepEqual(await valueAtLast(covered, []), []);
    },
  );

  test("callouts and their hint keep clear of every window", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { person, ask, showCallouts } = await openThree(cleanUp);
    await placeWindow(ask, "files", "bottom-left");
    await valueAtLast(() => positionOf(person, "files"), "bottom-left");
    await showCallouts(about("#save"), about("#nowhere"));
    await person.seesKey("Callouts without a place: 1");
    const covered = () => coveredCallouts(person);
    assert.deepEqual(await valueAtLast(covered, []), [], "files at the lower left");
    await person.press("Callouts without a place: 1");
    await person.seesKey("Collapse callout B");
    assert.deepEqual(await valueAtLast(covered, []), [], "the callout without a place is open");
    await placeWindow(ask, "files", "top-right");
    await placeWindow(ask, "conversation", "bottom-left");
    await valueAtLast(() => positionOf(person, "conversation"), "bottom-left");
    assert.deepEqual(await valueAtLast(covered, []), [], "the conversation at the lower left");
    await placeWindow(ask, "conversation", "top-left");
    await valueAtLast(() => positionOf(person, "conversation"), "top-left");
    assert.deepEqual(await valueAtLast(covered, []), [], "the conversation at the top left");
  });

  for (const height of [800, 700]) {
    test(`windows that change size give the page no error, ${height} px`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await openThree(cleanUp, { width: 1280, height });
      await ask({ word: "set", scope: "user", name: "textSize", value: 160 });
      await page.evaluate(() => {
        const errors: string[] = [];
        Reflect.set(globalThis, "errors", errors);
        addEventListener("error", ({ message }) => errors.push(message));
      });
      await placeWindow(ask, "conversation", "mark");
      await person.seesKey("In the panel");
      await placeWindow(ask, "files", "bottom-left");
      await valueAtLast(() => positionOf(person, "files"), "bottom-left");
      await person.click(".editor textarea");
      for (const line of ["One", "Two", "Three", "Four"]) {
        await page.keyboard.type(line);
        await page.keyboard.press("Shift+Enter");
        await page.waitForTimeout(200);
      }
      assert.deepEqual(await page.evaluate(() => Reflect.get(globalThis, "errors")), []);
    });
  }

  test("a corner that is taken cannot be chosen, and says by whom", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person } = await openThree(cleanUp);
    await person.press("Detach Conversation");
    await person.seesKey("In the panel");
    await openPositions(person, "conversation");
    await person.press("Top right");
    await valueAtLast(() => positionOf(person, "conversation"), "top-right");
    await person.press("Files");
    await person.press("Detach Files");
    await valueAtLast(() => positionOf(person, "files"), "bottom-left");

    for (const [name, off] of [
      ["files", ["Top right Taken: Conversation", "Bottom right Taken: Panel"]],
      ["conversation", ["Bottom left Taken: Files", "Bottom right Taken: Panel"]],
      ["panel", ["Bottom left Taken: Files", "Top right Taken: Conversation"]],
    ] as const) {
      const before = await positionOf(person, name);
      await openPositions(person, name);
      assert.deepEqual(await valueAtLast(() => offPositions(person), [...off]), off, name);
      assert.deepEqual(await brokenWords(person), [], "each title stands in one line");
      await person.press(off[0].split(" Taken")[0] ?? "");
      assert.deepEqual(await offPositions(person), off, `${name}: the picture stays`);
      assert.equal(await positionOf(person, name), before, name);
      await page.keyboard.press("Escape");
    }

    await pull(page, person, "files", { x: 1270, y: 30 });
    await person.sees("Taken: Conversation");
    await page.waitForTimeout(300);
    await page.mouse.up();
    assert.equal(await valueAtLast(() => positionOf(person, "files"), "floating"), "floating");
    assert.equal(await positionOf(person, "conversation"), "top-right");
  });

  test("settings that place all in one corner hide none of them", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await openThree(cleanUp);
    for (const name of ["files", "conversation", "panel"] as const) {
      await placeWindow(ask, name, "top-right");
    }
    const apart = { panel: "top-right", conversation: "bottom-right", files: "bottom-left" };
    const positions = (by: Person) => async () => ({
      panel: await positionOf(by, "panel"),
      conversation: await positionOf(by, "conversation"),
      files: await positionOf(by, "files"),
    });
    assert.deepEqual(await valueAtLast(positions(person), apart), apart);
    await page.reload();
    const again = await personAt(page);
    await again.seesKey("Close");
    assert.deepEqual(await valueAtLast(positions(again), apart), apart);
    for (const name of ["panel", "conversation", "files"] as const) {
      assert.deepEqual((await reachOf(again, name)).covered, [], `nothing covers ${name}`);
    }
  });

  test("the whole title and the state stand beside the keys", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const body = `<h1>Beds</h1><button id="bed">${longName}</button>`;
    const { page, person, ask } = await stageWith(cleanUp, body, 1280);
    await sendOne(page, person, "#bed");
    await reply(ask, "in-progress");
    await person.sees("How wide?");
    await detachConversation(person);
    await person.sees("In progress");
    const { title, ...head } = await headOf(person);
    assert.ok(longName.startsWith(title.replace("…", "")), title);
    assert.deepEqual(head, { isCut: false, rowsOfKeys: 1, under: [] });
  });

  test("a conversation stands where it stood before the page loaded again", inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageAt(cleanUp, "/page");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await sendOne(page, person, "#save");
    await reply(ask, "question");
    await person.sees("How wide?");
    await detachConversation(person);
    await person.seesKey("Close");
    const before = await placeOf(person);
    await page.reload();
    const again = await personAt(page);
    await again.seesKey("In the panel");
    assert.equal(await valueAtLast(() => placeOf(again), before), before);
  });

  test(
    "in a small room each head can be pressed, and brings its window to the front",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { page, person, ask } = await stageAt(cleanUp, "/page", smallRoom);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await sendOne(page, person, "#save");
      await reply(ask, "question");
      await person.sees("How wide?");
      await person.press("Files");
      await person.press("Detach Files");
      await person.seesKey("In the panel");
      for (const name of ["panel", "files"] as const) {
        assert.deepEqual((await reachOf(person, name)).covered, [], `nothing covers ${name}`);
      }
      await detachConversation(person);
      assert.deepEqual(await valueAtLast(() => coveredInHeads(person), []), []);
      const wholeRing = { name: "TEXTAREA", hasRing: true, cut: 0 };
      assert.deepEqual(await valueAtLast(() => ringOf(person), wholeRing), wholeRing);
      for (const name of ["files", "panel", "conversation"] as const) {
        await bringToFront(page, person, name);
      }
      await page.reload();
      const again = await personAt(page);
      await again.sees("How wide?");
      await again.seesKey("Close");
      assert.deepEqual(await valueAtLast(() => coveredInHeads(again), []), [], "loaded again");
      for (const name of ["panel", "files", "conversation"] as const) {
        await bringToFront(page, again, name);
      }
    },
  );
});
