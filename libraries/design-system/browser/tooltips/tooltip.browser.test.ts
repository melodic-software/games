import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import type { Page } from "@melodic-software/browser-fixtures";

import { inBrowser, openExample } from "#open-example.ts";

import { linesOf } from "./tooltip-text.ts";

const nameWait = 700;
const wait = 1500;
const crossing = 300;
const hold = 500;
const longAfter = 2000;
const window = { width: 1366, height: 768 };
const save = { x: 350, y: 220 };
const nextToSave = { x: 420, y: 220 };
const play = { x: 350, y: 420 };
const menu = { x: 350, y: 520 };
const add = { x: 350, y: 620 };
const nowhere = { x: 900, y: 600 };
const howItSaves = "Keeps every value on this computer until you clear it";

type Point = typeof save;

async function putControls(page: Page): Promise<Page> {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.clock.install({ time: 0 });
  await page.evaluate(async (description) => {
    const parts: typeof import("../index.ts") = await import(`${location.origin}/index.ts`);
    document.body.replaceChildren();
    const screen = parts.openScreen({ name: "controls" });
    const reached: string[] = [];
    const put = (left: number, top: number, control: HTMLElement): HTMLElement => {
      control.style.cssText = `position: absolute; left: ${left}px; top: ${top}px; width: 60px; height: 40px`;
      for (const kind of ["click", "contextmenu"]) {
        control.addEventListener(kind, () => reached.push(`${kind} ${control.id}`));
      }
      return control;
    };
    const { make } = parts;
    const save = make(
      "button",
      { id: "save", title: description },
      make("span", {}, "Save"),
      make("i", {}, "!"),
    );
    save.lastElementChild?.setAttribute("aria-hidden", "true");
    const lamp = make(
      "div",
      { id: "lamp", class: "takes-hands", "aria-description": "Shines at night" },
      "Lamp",
    );
    screen.add(
      put(320, 200, save),
      put(390, 200, make("button", { id: "copy", title: "Takes it along" }, "Copy")),
      put(320, 400, make("button", { id: "play", title: "How to play" }, make("kbd", {}, "H"))),
      put(320, 500, make("button", { id: "menu", title: " Menu" }, "Menu ")),
      put(320, 600, make("button", { id: "add", title: "Or drop it here", "aria-label": "Add" })),
      put(500, 600, make("input", { id: "field", "aria-label": "Field" })),
      put(600, 600, lamp),
    );
    await screen.ready;
    Object.assign(globalThis, { reached, root: screen.root });
  }, howItSaves);
  await page.clock.pauseAt(1000);
  return page;
}

const openWithMouse = async (t: TestContext): Promise<Page> => putControls(await openExample(t));

async function openWithFinger(t: TestContext) {
  const example = await openExample(t);
  const browser = example.context().browser();
  assert.ok(browser);
  const context = await browser.newContext({ viewport: window, hasTouch: true });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(example.url());
  await page.locator(".controls").waitFor();
  await putControls(page);
  const input = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: Point[]) =>
    input.send("Input.dispatchTouchEvent", { type, touchPoints });
  return {
    page,
    press: (at: Point) => touch("touchStart", [at]),
    move: (at: Point) => touch("touchMove", [at]),
    lift: () => touch("touchEnd", []),
  };
}

const moveTo = (page: Page, { x, y }: Point): Promise<void> => page.mouse.move(x, y);
const isOpen = (page: Page): Promise<boolean> => page.locator(".tip").isVisible();
const seenIn = async (page: Page): Promise<string[]> => {
  const lines = await page.locator(".tip-name > *, .tip-description").all();
  const seen = await Promise.all(
    lines.map(async (line) => ((await line.isVisible()) ? line.innerText() : "")),
  );
  return seen.filter((words) => words !== "");
};
const reachedIn = (page: Page): Promise<string[]> =>
  page.evaluate(() => Reflect.get(globalThis, "reached").splice(0));

async function restOn(page: Page, at: Point): Promise<void> {
  await moveTo(page, at);
  await page.clock.runFor(wait);
}
async function onTooltip(page: Page): Promise<Point> {
  const box = await page.locator(".tip").boundingBox();
  assert.ok(box);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function spokenOf(page: Page, id: string): Promise<{ name: string; description: string }> {
  const session = await page.context().newCDPSession(page);
  const { result } = await session.send("Runtime.evaluate", {
    expression: `root.getElementById("${id}")`,
  });
  const { nodes } = await session.send("Accessibility.getPartialAXTree", {
    objectId: result.objectId ?? "",
    fetchRelatives: false,
  });
  const [node] = nodes;
  return { name: node?.name?.value ?? "", description: node?.description?.value ?? "" };
}

test("a tooltip names a picture and its key, and says under it what it does", () => {
  const seen = { name: "How to play", words: " ", key: "", description: " Opens\n the rules " };
  assert.deepEqual(linesOf({ ...seen, unwrittenKey: "H" }), {
    name: "How to play",
    key: "H",
    description: "Opens the rules",
  });
});

test("a number or a sign is no word, so its name comes", () => {
  for (const words of ["1", "+"]) {
    const lines = { name: "Drafts", key: "", description: "" };
    assert.deepEqual(linesOf({ name: "Drafts", words, key: "", description: "" }), lines);
  }
});

test("The name of a control with words explains it when nothing else does.", () => {
  const seen = { name: "Agent: Offline", words: "Offline", key: "", description: "" };
  assert.deepEqual(linesOf(seen), { name: "", key: "", description: "Agent: Offline" });
  assert.equal(linesOf({ ...seen, name: "Offline" }), undefined);
  const explained = { ...seen, description: "It is not there" };
  assert.deepEqual(linesOf(explained), { name: "", key: "", description: "It is not there" });
});

test("a tooltip names a key that is not written on the control", () => {
  const seen = { name: "Pen", words: "Pen", key: "", unwrittenKey: "D", description: "Draws" };
  assert.deepEqual(linesOf(seen), { name: "", key: "D", description: "Draws" });
  assert.deepEqual(linesOf({ ...seen, unwrittenKey: "" }), {
    name: "",
    key: "",
    description: "Draws",
  });
});

test("A tooltip said again what stood on the control.", () => {
  const seen = { name: "Menu", words: "\n Menu ", key: "Esc", description: "" };
  assert.equal(linesOf(seen), undefined);
  assert.equal(linesOf({ ...seen, description: "Menu" }), undefined);
  assert.equal(linesOf({ ...seen, unwrittenKey: "Esc" }), undefined);
  assert.equal(linesOf({ ...seen, name: "", words: "Ready" }), undefined);
  assert.deepEqual(linesOf({ ...seen, description: "Opens it" }), {
    name: "",
    key: "",
    description: "Opens it",
  });
});

test("The browser showed a tooltip of its own beside ours.", inBrowser, async (t) => {
  const page = await openExample(t);
  const middle = page.getByRole("button", { name: "Middle" });
  const tip = page.locator(".tip");
  await middle.hover();
  await tip.waitFor();
  assert.equal(await tip.locator("span").textContent(), "Middle");
  assert.equal(await middle.getAttribute("title"), null);
  assert.equal(await middle.getAttribute("aria-label"), "Middle");
  assert.equal(await middle.getAttribute("aria-description"), null);
  await page.mouse.move(700, 20);
  await tip.waitFor({ state: "hidden" });
});

test("A screen reader lost what a button with words does.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  const before = await spokenOf(page, "save");
  assert.deepEqual(before, { name: "Save", description: howItSaves });
  await restOn(page, save);
  assert.equal(await page.locator("#save").getAttribute("title"), null);
  assert.deepEqual(await spokenOf(page, "save"), before);
});

test("a button without words is called by its title", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, play);
  assert.deepEqual(await spokenOf(page, "play"), { name: "How to play", description: "" });
  assert.deepEqual(await seenIn(page), ["How to play"]);
});

test("A button that changed kept its first name.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, play);
  await page.locator("#play").evaluate((control) => control.setAttribute("title", "Pause"));
  assert.deepEqual(await seenIn(page), ["Pause"]);
  assert.deepEqual(await spokenOf(page, "play"), { name: "Pause", description: "" });
});

test("A button whose shortcut changed kept the first one.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  const button = page.locator("#add");
  const setShortcut = (key: string): Promise<void> =>
    button.evaluate((control, given) => control.setAttribute("aria-keyshortcuts", given), key);
  await setShortcut("N");
  await restOn(page, add);
  assert.deepEqual(await seenIn(page), ["Add", "N", "Or drop it here"]);
  await setShortcut("M");
  assert.deepEqual(await seenIn(page), ["Add", "M", "Or drop it here"]);
});

test("the description stands under the name, in lighter letters", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, add);
  assert.deepEqual(await seenIn(page), ["Add", "Or drop it here"]);
  const [name, description] = await Promise.all(
    [".tip-name span", ".tip-description"].map((line) =>
      page.locator(line).evaluate((node) => {
        const { top, bottom } = node.getBoundingClientRect();
        return { top, bottom, weight: Number(getComputedStyle(node).fontWeight) };
      }),
    ),
  );
  assert.ok(name && description);
  assert.ok(description.top >= name.bottom);
  assert.ok(description.weight < name.weight);
});

for (const size of [window, { width: 320, height: 568 }, { width: 700, height: 200 }]) {
  const { width, height } = size;
  const title = `At ${width} x ${height} a tooltip ran out of the window, or covered its button.`;
  test(title, inBrowser, async (t) => {
    const page = await putControls(await openExample(t, size));
    const openAt = async (x: number, y: number) => {
      const button = page.locator("#save");
      await button.evaluate(
        (node, [left, top]) => {
          node.ariaDescription = "Keeps every value on this computer until you clear it. ".repeat(
            3,
          );
          Object.assign(node.style, {
            left: `${left}%`,
            top: `${top}%`,
            translate: `-${left}% -${top}%`,
          });
        },
        [x, y],
      );
      const under = await button.boundingBox();
      assert.ok(under);
      await restOn(page, { x: under.x + under.width / 2, y: under.y + under.height / 2 });
      const seen = await page.locator(".tip").evaluate((node, key) => {
        const box = node.getBoundingClientRect();
        const isBeside = box.right <= key.x || box.left >= key.x + key.width;
        const isAboveIt = box.bottom <= key.y;
        const isBelowIt = box.top >= key.y + key.height;
        const isInWindow =
          Math.min(box.left, box.top, innerWidth - box.right, innerHeight - box.bottom) >= 0;
        const isWhole = node.scrollHeight <= node.clientHeight;
        return {
          width: box.width,
          isGood: (isBeside || isAboveIt || isBelowIt) && isInWindow && isWhole,
        };
      }, under);
      await page.keyboard.press("Escape");
      await moveTo(page, { x: 0, y: y > 50 ? 0 : height - 1 });
      return seen;
    };
    const places = [
      [0, 0],
      [100, 0],
      [50, 50],
      [0, 100],
      [100, 100],
      [0, 0],
    ] as const;
    const seen: Awaited<ReturnType<typeof openAt>>[] = [];
    for (const [x, y] of places) {
      seen.push(await openAt(x, y));
    }
    assert.deepEqual(
      places.filter((_, at) => !seen[at]?.isGood),
      [],
    );
    assert.equal(seen.at(-1)?.width, seen[0]?.width, "the last place leaves no width behind");
  });
}

test("a button with words shows only what it does", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, nextToSave);
  assert.deepEqual(await seenIn(page), ["Takes it along"]);
});

test("what a screen reader says of a control is seen too", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, { x: 620, y: 620 });
  assert.deepEqual(await seenIn(page), ["Shines at night"]);
});

test("An empty tooltip came where nothing was left to say.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, menu);
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
  assert.equal(await page.locator("#menu").getAttribute("title"), null);
});

test("a finger that holds a button reads it and does not press it", inBrowser, async (t) => {
  const { page, press, lift } = await openWithFinger(t);
  await press(save);
  await page.clock.runFor(hold - 1);
  assert.equal(await isOpen(page), false);
  await page.clock.runFor(1);
  assert.deepEqual(await seenIn(page), [howItSaves]);
  await page.locator("#save").dispatchEvent("contextmenu", { bubbles: true, cancelable: true });
  await lift();
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), true);
  assert.deepEqual(await reachedIn(page), []);
});

test("The menu of the phone came before the tooltip.", inBrowser, async (t) => {
  const { page, press } = await openWithFinger(t);
  await press(save);
  await page.clock.runFor(hold - 100);
  const isPrevented = await page
    .locator("#save")
    .evaluate(
      (control) =>
        !control.dispatchEvent(
          new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true }),
        ),
    );
  assert.equal(isPrevented, true);
  assert.deepEqual(await reachedIn(page), []);
});

test("a finger that lifts early presses the button", inBrowser, async (t) => {
  const { page, press, lift } = await openWithFinger(t);
  await press(save);
  await page.clock.runFor(hold - 1);
  await lift();
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
  assert.deepEqual(await reachedIn(page), ["click save"]);
});

test("a finger that moves on shows nothing, and one that trembles does", inBrowser, async (t) => {
  const { page, press, move, lift } = await openWithFinger(t);
  const holdWhileMoving = async (pixels: number): Promise<void> => {
    await press(save);
    await page.locator("#save").evaluate((control, clientX) => {
      const pointerId = Reflect.get(globalThis, "finger");
      control.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          composed: true,
          pointerId,
          pointerType: "touch",
          clientX,
          clientY: 220,
        }),
      );
    }, save.x + pixels);
    await page.clock.runFor(hold);
  };
  await page.evaluate(() =>
    addEventListener(
      "pointerdown",
      ({ pointerId }) => Reflect.set(globalThis, "finger", pointerId),
      true,
    ),
  );
  await holdWhileMoving(11);
  assert.equal(await isOpen(page), false);
  await lift();
  assert.deepEqual(await reachedIn(page), ["click save"]);
  await holdWhileMoving(10);
  assert.equal(await isOpen(page), true);
  await lift();
  await press(save);
  await move({ x: save.x + 25, y: save.y });
  await page.clock.runFor(hold);
  assert.equal(await isOpen(page), false);
});

test("the next press anywhere closes what a finger opened, and counts", inBrowser, async (t) => {
  const { page, press, lift } = await openWithFinger(t);
  for (const { at, reached } of [
    { at: nowhere, reached: [] },
    { at: save, reached: ["click save"] },
    { at: menu, reached: ["click menu"] },
  ]) {
    await press(save);
    await page.clock.runFor(hold);
    await lift();
    assert.equal(await isOpen(page), true);
    await press(at);
    assert.equal(await isOpen(page), false);
    await lift();
    assert.deepEqual(await reachedIn(page), reached);
  }
});

test("The keyboard could not press a button that a finger had read.", inBrowser, async (t) => {
  const { page, press, lift } = await openWithFinger(t);
  await press(save);
  await page.clock.runFor(hold);
  await lift();
  await page.locator("#save").evaluate((control: HTMLElement) => control.click());
  assert.deepEqual(await reachedIn(page), ["click save"]);
});

test("The menu key did nothing after a finger had read a button.", inBrowser, async (t) => {
  const { page, press, lift } = await openWithFinger(t);
  await press(save);
  await page.clock.runFor(hold);
  await lift();
  await page.keyboard.press("Shift");
  await page.locator("#save").dispatchEvent("contextmenu", { bubbles: true, cancelable: true });
  assert.deepEqual(await reachedIn(page), ["contextmenu save"]);
});

test("The tooltip went when the finger left a field that was in use.", inBrowser, async (t) => {
  const { page, press, lift } = await openWithFinger(t);
  await page.locator("#field").focus();
  await press(save);
  await page.clock.runFor(hold);
  await lift();
  assert.equal(await isOpen(page), true);
  assert.ok(await page.locator("#field").evaluate((field) => field.matches(":focus")));
});

test("what comes under a mouse that rests opens no tooltip", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await moveTo(page, nowhere);
  await page.locator("#save").evaluate((control, { x, y }) => {
    control.style.left = `${x - 20}px`;
    control.style.top = `${y - 20}px`;
  }, nowhere);
  await page.screenshot();
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
  await restOn(page, { x: nowhere.x + 1, y: nowhere.y });
  assert.deepEqual(await seenIn(page), [howItSaves]);
});

test("a picture tells its name first, and what it does after a rest", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await moveTo(page, add);
  await page.clock.runFor(nameWait - 1);
  assert.equal(await isOpen(page), false);
  await page.clock.runFor(1);
  assert.deepEqual(await seenIn(page), ["Add"]);
  await page.clock.runFor(wait - nameWait - 1);
  assert.deepEqual(await seenIn(page), ["Add"]);
  await page.clock.runFor(1);
  assert.deepEqual(await seenIn(page), ["Add", "Or drop it here"]);
});

test("a control with words says nothing until the mouse has rested on it", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await moveTo(page, save);
  await page.clock.runFor(wait - 1);
  assert.equal(await isOpen(page), false);
  await page.clock.runFor(1);
  assert.deepEqual(await seenIn(page), [howItSaves]);
});

test("The tooltip of a field said its label or its hint again.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  const field = page.locator("#field");
  await field.evaluate((node) => node.setAttribute("placeholder", "Field"));
  await field.evaluate((node) => node.setAttribute("title", "Up to ten words"));
  await restOn(page, { x: 530, y: 620 });
  assert.deepEqual(await seenIn(page), ["Up to ten words"]);
  await field.evaluate((node: HTMLInputElement) => {
    node.value = "Lamp";
  });
  await moveTo(page, nowhere);
  await restOn(page, { x: 530, y: 620 });
  assert.deepEqual(await seenIn(page), ["Field", "Up to ten words"]);
});

test("a mouse can go onto the tooltip and read on", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, save);
  await moveTo(page, await onTooltip(page));
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), true);
});

test("What a key had opened went when the mouse came to read it.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.keyboard.press("Tab");
  await page.clock.runFor(wait);
  await moveTo(page, save);
  await moveTo(page, await onTooltip(page));
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), true);
});

test(
  "What the keyboard had opened took the press of the button under it.",
  inBrowser,
  async (t) => {
    const page = await openWithMouse(t);
    await page.keyboard.press("Tab");
    await page.clock.runFor(wait);
    const at = await onTooltip(page);
    await page.locator("#copy").evaluate((button, { x, y }) => {
      button.style.left = `${x - 30}px`;
      button.style.top = `${y - 20}px`;
    }, at);
    assert.equal(await isOpen(page), true);
    await page.mouse.click(at.x, at.y);
    assert.deepEqual(await reachedIn(page), ["click copy"]);
    assert.equal(await isOpen(page), false);
  },
);

test("The tooltip stayed after the mouse had left.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, save);
  for (const from of [save, await onTooltip(page)]) {
    await moveTo(page, from);
    assert.equal(await isOpen(page), true);
    await moveTo(page, nowhere);
    assert.equal(await isOpen(page), false);
    await restOn(page, save);
  }
  await moveTo(page, nextToSave);
  assert.equal(await isOpen(page), false, "the next button does not hold it");
});

test("the tooltip waits for a mouse that comes across the gap", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, save);
  const edge = 240;
  const cross = async (...steps: readonly number[]): Promise<void> => {
    for (const y of steps) {
      await moveTo(page, { x: save.x, y });
      await page.clock.runFor(crossing - 1);
      assert.equal(await isOpen(page), true, `at ${y}`);
    }
  };
  await cross(edge + 1, edge + 3, edge + 5, edge + 10);
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), true, "it stays under the mouse");
  await moveTo(page, { x: save.x, y: edge + 3 });
  assert.equal(await isOpen(page), false, "on the way back it goes");
  await moveTo(page, nowhere);
  await restOn(page, save);
  await cross(edge + 3);
  await moveTo(page, { x: save.x, y: edge + 1 });
  assert.equal(await isOpen(page), false, "whoever turns round is not on the way");
  await moveTo(page, nowhere);
  await restOn(page, save);
  await cross(edge + 3);
  await page.clock.runFor(1);
  assert.equal(await isOpen(page), false, "whoever stops in the gap does not hold it");
});

test(
  "An explanation that came kept the tooltip after the mouse had left.",
  inBrowser,
  async (t) => {
    const page = await openWithMouse(t);
    await moveTo(page, add);
    await page.clock.runFor(wait - 100);
    assert.deepEqual(await seenIn(page), ["Add"]);
    await moveTo(page, { x: add.x, y: 643 });
    await page.clock.runFor(crossing - 1);
    assert.deepEqual(await seenIn(page), ["Add", "Or drop it here"]);
    await page.clock.runFor(1);
    assert.equal(await isOpen(page), false);
  },
);

test("One tooltip came after the other along a row of pictures.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  for (const at of [play, add, play]) {
    await moveTo(page, at);
    await page.clock.runFor(nameWait - 1);
    assert.equal(await isOpen(page), false);
  }
  await page.clock.runFor(1);
  assert.deepEqual(await seenIn(page), ["How to play"]);
  await moveTo(page, add);
  await page.clock.runFor(nameWait - 1);
  assert.equal(await isOpen(page), false, "also after one was open");
});

test(
  "A new button under a press that replaced the old one explained itself.",
  inBrowser,
  async (t) => {
    const page = await openWithMouse(t);
    await page.locator("#save").evaluate((old) => {
      old.addEventListener("click", () => {
        const next = old.cloneNode(true);
        if (next instanceof HTMLElement) {
          next.ariaDescription = "Takes it back";
          old.replaceWith(next);
        }
      });
    });
    await moveTo(page, save);
    await page.mouse.down();
    await page.mouse.up();
    await restOn(page, { x: save.x + 2, y: save.y });
    assert.equal(await isOpen(page), false);
    await moveTo(page, nowhere);
    await restOn(page, save);
    assert.deepEqual(await seenIn(page), ["Takes it back"]);
  },
);

const endings: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  Escape: (page) => page.keyboard.press("Escape"),
  "any other key": (page) => page.keyboard.press("w"),
  "a turn of the wheel": (page) => page.mouse.wheel(0, 10),
  "a press": (page) => page.mouse.down(),
  "a lost focus": (page) => page.locator("#field").evaluate((field) => field.blur()),
};
for (const [ending, end] of Object.entries(endings)) {
  test(`${ending} closes the tooltip at once`, inBrowser, async (t) => {
    const page = await openWithMouse(t);
    if (ending === "a lost focus") {
      await page.locator("#field").focus();
    }
    await restOn(page, save);
    assert.equal(await isOpen(page), true);
    await end(page);
    await page.locator(".tip").waitFor({ state: "hidden" });
  });
}

test("The tooltip covered what a press had opened.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await restOn(page, save);
  await page.mouse.down();
  await page.mouse.up();
  const words = await page.locator("#save span").boundingBox();
  const sign = await page.locator("#save i").boundingBox();
  assert.ok(words && sign);
  for (const { x, y, width, height } of [words, sign, words]) {
    await restOn(page, { x: x + width / 2, y: y + height / 2 });
    await page.clock.runFor(longAfter);
    assert.equal(await isOpen(page), false);
  }
  await page.locator("#copy").focus();
  await page.keyboard.press("Shift+Tab");
  await page.clock.runFor(longAfter);
  assert.equal(await page.locator("#save").evaluate((one) => one.matches(":focus")), true);
  assert.equal(await isOpen(page), false, "also when the keyboard comes back to it");
  await moveTo(page, nowhere);
  await restOn(page, save);
  assert.equal(await isOpen(page), true);
});

test("The panel explained itself while its field was in use.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.evaluate(() => {
    const root = Reflect.get(globalThis, "root") as ShadowRoot;
    const panel = document.createElement("section");
    panel.id = "panel";
    panel.role = "region";
    panel.tabIndex = 0;
    panel.ariaLabel = "Panel";
    panel.ariaDescription = "Arrow keys move it";
    const field = document.createElement("textarea");
    field.id = "words";
    panel.append(field);
    root.append(panel);
  });
  await page.locator("#panel").focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.locator("#words").evaluate((one) => one.matches(":focus")), true);
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
  await page.keyboard.press("Shift+Tab");
  await page.clock.runFor(longAfter);
  assert.deepEqual(await seenIn(page), ["Panel", "Arrow keys move it"]);
});

test("The help of a handle covered what stood under its title.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.evaluate(() => {
    const root = Reflect.get(globalThis, "root") as ShadowRoot;
    const handle = document.createElement("div");
    handle.title = "Drag to move";
    const title = document.createElement("h2");
    title.id = "title";
    title.tabIndex = -1;
    title.textContent = "Which one?";
    const slide = document.createElement("input");
    slide.id = "slide";
    slide.type = "range";
    handle.append(title, slide);
    root.append(handle);
  });
  await page.keyboard.press("Shift");
  await page.locator("#title").focus();
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
  await page.keyboard.press("Tab");
  await page.clock.runFor(wait);
  assert.deepEqual(await seenIn(page), ["Drag to move"]);
});

test("The tooltip covered the field that a press had opened.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.locator("#field").evaluate((field) => field.setAttribute("title", "Up to ten words"));
  await page.mouse.click(nowhere.x, nowhere.y);
  await page.locator("#field").focus();
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
});

test("A tooltip stood over the page while its button scrolled away.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.evaluate(() => {
    const root = Reflect.get(globalThis, "root") as ShadowRoot;
    const area = document.createElement("div");
    area.style.cssText =
      "position: absolute; left: 320px; top: 200px; width: 90px; height: 120px; overflow: auto";
    const row = document.createElement("div");
    row.style.cssText = "position: relative; height: 900px";
    const save = root.getElementById("save");
    save?.style.setProperty("left", "0");
    save?.style.setProperty("top", "0");
    row.append(save ?? "");
    area.append(row);
    root.getElementById("copy")?.before(area);
    Object.assign(globalThis, { area });
  });
  const scrollTo = (top: number) =>
    page.evaluate(async (to) => {
      Reflect.get(globalThis, "area").scrollTop = to;
      await new Promise((done) => {
        Reflect.get(globalThis, "area").addEventListener("scroll", done, { once: true });
      });
    }, top);
  await restOn(page, save);
  const before = await page.locator(".tip").boundingBox();
  await scrollTo(10);
  const after = await page.locator(".tip").boundingBox();
  assert.equal(Math.round((before?.y ?? 0) - (after?.y ?? 0)), 10, "it goes along in view");
  await scrollTo(80);
  assert.equal(await isOpen(page), false, "out of view");
  await scrollTo(0);
  await moveTo(page, nowhere);
  await moveTo(page, save);
  await scrollTo(80);
  await page.clock.runFor(wait);
  assert.equal(await isOpen(page), false, "gone while it waited");
});

test("a key that moves on waits as long as a mouse", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.locator("#menu").focus();
  await page.keyboard.press("Tab");
  await page.clock.runFor(nameWait - 1);
  assert.equal(await isOpen(page), false);
  await page.clock.runFor(1);
  assert.deepEqual(await seenIn(page), ["Add"]);
  await page.clock.runFor(wait - nameWait);
  assert.deepEqual(await seenIn(page), ["Add", "Or drop it here"]);
});

test("the keyboard finds the tooltip of the button it comes to", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.keyboard.press("Tab");
  await page.clock.runFor(wait);
  assert.deepEqual(await seenIn(page), [howItSaves]);
});

test("Fast typing after Tab opened the tooltip over the field.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.locator("#copy").focus();
  await page.keyboard.down("Tab");
  await page.keyboard.press("w");
  await page.keyboard.up("Tab");
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
});

test("The tooltip opened where a script had moved the focus.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.evaluate(() => {
    const root = Reflect.get(globalThis, "root") as ShadowRoot;
    root.addEventListener("keydown", (event) => {
      if (event instanceof KeyboardEvent && ["2", "Enter"].includes(event.key)) {
        root.getElementById("play")?.focus();
      }
    });
  });
  for (const key of ["2", "Enter"]) {
    await page.locator("#field").focus();
    await page.keyboard.press(key);
    await page.clock.runFor(longAfter);
    assert.equal(await page.locator("#play").evaluate((one) => one.matches(":focus")), true);
    assert.equal(await isOpen(page), false, key);
  }
  await page.keyboard.press("Shift+Tab");
  await page.clock.runFor(wait);
  assert.deepEqual(await seenIn(page), ["Takes it along"]);
});

test("A script opened a tooltip after Tab had gone into a frame.", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.srcdoc = "<button>Inside</button>";
    document.body.append(frame);
  });
  const inside = page.frameLocator("iframe").getByRole("button");
  await inside.waitFor();
  await page.locator("#field").focus();
  await page.keyboard.press("Tab");
  assert.ok(await inside.evaluate((one) => one.matches(":focus")));
  await page.locator("#play").focus();
  assert.ok(await page.locator("#play").evaluate((one) => one.matches(":focus-visible")));
  await page.clock.runFor(longAfter);
  assert.equal(await isOpen(page), false);
});

test("the keyboard finds the tooltip when it comes from a frame", inBrowser, async (t) => {
  const page = await openWithMouse(t);
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.srcdoc = "<button>Inside</button>";
    document.body.prepend(frame);
  });
  await page.frameLocator("iframe").getByRole("button").focus();
  await page.keyboard.press("Tab");
  await page.clock.runFor(wait);
  assert.deepEqual(await seenIn(page), [howItSaves]);
});
