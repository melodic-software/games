import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import type { Page } from "@melodic-software/browser-fixtures";
import type { PartsScreen } from "@melodic-software/design-system";

import { inBrowser, openEditor, openPage, openPanel } from "./fixtures/open-example.ts";

async function compareKites(t: TestContext): Promise<Page> {
  const page = await openPage(t, { width: 1366, height: 768 });
  await page.keyboard.press("v");
  await page.keyboard.press("b");
  return page;
}
const boxes = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((all) =>
    all.map((one) => {
      const { left, right, height } = one.getBoundingClientRect();
      return { left, right, height };
    }),
  );

test("The right edges differed where the list had a scrollbar.", inBrowser, async (t) => {
  for (const [width, height] of [
    [1366, 768],
    [3840, 2160],
  ] as const) {
    const page = await openPanel(t, { width, height, count: 60 });
    const list = page.locator(".value-list");
    assert.ok(await list.evaluate((one) => one.scrollHeight > one.clientHeight), "the list rolls");
    const edges = await Promise.all(
      [".value-list > *", ".value-help", ".finder", ".value-panel > .radio-group"].map((one) =>
        boxes(page, one),
      ),
    );
    const right = edges.flat().flatMap((one) => (one.height > 0 ? [one.right] : []));
    assert.ok(right.length >= 4);
    const apart = Math.max(...right) - Math.min(...right);
    assert.ok(apart < 1, `${apart} pixels apart at ${width} wide`);
  }
});

test("A panel with three values was as high as the window.", inBrowser, async (t) => {
  const page = await openPanel(t, { width: 1920, height: 1080, count: 3 });
  const [panel] = await boxes(page, ".value-panel");
  assert.ok((panel?.height ?? 1080) < 700, `${panel?.height} pixels`);
});

test("A value that was found in another list could not be reached.", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 3 });
  await page.locator(".finder input").fill("crumbs");
  await page.getByRole("button", { name: "Go to Toaster" }).click();
  await page.locator(".radio-group [aria-checked=true]", { hasText: "Toaster" }).waitFor();
  assert.equal(await page.locator(".finder input").inputValue(), "", "the search is over");
  assert.ok(await page.locator(".value-list").getByText("Crumbs").first().isVisible());
});

test("The editor alone found a value and lost it again.", inBrowser, async (t) => {
  const page = await openEditor(t);
  const hasFocus = (label: string) =>
    page.waitForFunction(
      (words) => {
        const row = document
          .querySelector("[data-screen]")
          ?.shadowRoot?.activeElement?.closest(".row");
        return row?.textContent?.includes(words) && row.checkVisibility();
      },
      label,
      { timeout: 5000 },
    );
  assert.equal(await page.locator(".value-list .row").first().isVisible(), false, "folded");
  const search = page.locator(".finder input");
  await search.press("Tab");
  await page.locator(".group-head:focus").first().waitFor({ timeout: 5000 });
  await search.fill("value 2");
  await search.press("Enter");
  await hasFocus("Value 2");
  await search.fill("crumbs");
  await page.getByRole("button", { name: "Go to Toaster" }).click();
  await hasFocus("Crumbs");
  assert.equal(await search.inputValue(), "", "the search is over");
});

test("Comparing left the value that differs in its folded group.", inBrowser, async (t) => {
  const page = await openEditor(t);
  await page.evaluate(() => {
    const { state }: import("./value-editor.ts").ValueEditor = Reflect.get(globalThis, "editor");
    const [, id = ""] = state.book.idsOf("Stapler");
    state.book.set({ subject: "Stapler", id }, 7);
  });
  const row = page.locator(".value-list .row").nth(1);
  assert.equal(await row.isVisible(), false, "folded");
  await page.getByRole("button", { name: "Compare" }).click();
  await row.waitFor({ timeout: 5000 });
});

test("the editor alone tells a look at the other slot from a change", inBrowser, async (t) => {
  const page = await openEditor(t);
  const happened = () => page.evaluate(() => Reflect.get(globalThis, "happened") as string[]);
  const set = (subject: string) =>
    page.evaluate((subject) => {
      const { state }: import("./value-editor.ts").ValueEditor = Reflect.get(globalThis, "editor");
      const [id = ""] = state.book.idsOf(subject);
      state.book.set({ subject, id }, 7);
    }, subject);
  await set("Stapler");
  await page.getByRole("button", { name: "Compare" }).click();
  await page.getByRole("button", { name: "Hold to see B" }).hover();
  await page.mouse.down();
  await set("Toaster");
  await page.mouse.up();
  assert.deepEqual(await happened(), ["Stapler", "peeked", "Toaster", "back", "Stapler"]);
});

test(
  "What came from elsewhere went into the slot that was only looked at.",
  inBrowser,
  async (t) => {
    const page = await openEditor(t);
    await page.evaluate(() => {
      const { state }: import("./value-editor.ts").ValueEditor = Reflect.get(globalThis, "editor");
      const [id = ""] = state.book.idsOf("Stapler");
      state.book.set({ subject: "Stapler", id }, 7);
    });
    await page.getByRole("button", { name: "Compare" }).click();
    await page.getByRole("button", { name: "Hold to see B" }).hover();
    await page.mouse.down();
    await page.evaluate(() => {
      const { follow, state }: import("./value-editor.ts").ValueEditor = Reflect.get(
        globalThis,
        "editor",
      );
      follow(state.book.valuesOf("Stapler"), "Gale");
    });
    await page.mouse.up();
    const slots = await page.evaluate(() => {
      const { state }: import("./value-editor.ts").ValueEditor = Reflect.get(globalThis, "editor");
      const { book } = state;
      return [book.activeOf("Stapler"), book.nameOf("Stapler", "A"), book.nameOf("Stapler", "B")];
    });
    assert.deepEqual(slots, ["A", "Gale", ""]);
  },
);

test(
  "a number that is typed goes to the nearest step, and one key takes it back",
  inBrowser,
  async (t) => {
    const page = await openPanel(t, { count: 1 });
    const slider = page.getByRole("slider", { name: "Value 1", exact: true });
    const number = page.getByLabel("Value 1 in numbers");
    await slider.focus();
    await page.keyboard.type("7.4");
    await page.keyboard.press("Enter");
    assert.equal(await slider.getAttribute("aria-valuenow"), "7");
    assert.equal(await number.inputValue(), "7");
    await page.keyboard.press("Control+z");
    await page.waitForFunction(() => {
      const root = document.querySelector("[data-screen]")?.shadowRoot;
      return root?.querySelector(".row .slider")?.getAttribute("aria-valuenow") === "5";
    });
    await number.fill("99");
    await page.keyboard.press("Enter");
    assert.ok(await page.getByRole("alert").getByText("Give a number from 0 to 10.").isVisible());
    assert.equal(await slider.getAttribute("aria-valuenow"), "5");
  },
);

test("One digit on a slider was shown, and not taken.", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2 });
  const [first, second] = ["Value 1", "Value 2"].map((name) =>
    page.getByRole("slider", { name, exact: true }),
  );
  await first?.focus();
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  assert.equal(await first?.getAttribute("aria-valuenow"), "7");
  await second?.focus();
  await page.keyboard.type("8");
  await page.keyboard.press("Tab");
  assert.equal(await second?.getAttribute("aria-valuenow"), "8");
  await second?.focus();
  await page.keyboard.type("3");
  await page.keyboard.press("Escape");
  assert.equal(await second?.getAttribute("aria-valuenow"), "8", "Esc takes nothing");
  assert.equal(await page.getByLabel("Value 2 in numbers").inputValue(), "8");
});

test(
  "The first time it was opened, the panel stood there without the styles of its rows.",
  inBrowser,
  async (t) => {
    const page = await openPanel(t, { count: 3 });
    await page.route("**/value-editors.css*", async (route) => {
      await new Promise((done) => setTimeout(done, 600));
      await route.continue();
    });
    await page.reload({ waitUntil: "commit" });
    const first = await page.waitForFunction(() => {
      const root = document.querySelector("[data-screen]")?.shadowRoot;
      const row = root?.querySelector(".value-panel:not([hidden]) .row");
      return row && getComputedStyle(row).display;
    });
    assert.equal(await first.jsonValue(), "grid");
  },
);

test("A long list did not say what the other one has.", inBrowser, async (t) => {
  const page = await compareKites(t);
  await page.getByRole("button", { name: "Cloth: Nylon" }).click();
  await page.getByRole("menuitem", { name: "Rice paper" }).click();
  await page.locator(".row-list[data-other=B]").click();
  const row = page.getByRole("menuitem", { name: "Nylon" });
  assert.equal(await row.locator("small").textContent(), "B");
});

test("the other one is seen for as long as its key is down", inBrowser, async (t) => {
  const page = await compareKites(t);
  await page.getByRole("radio", { name: "Knotted rope" }).click();
  const now = page.locator(".row [aria-checked=true]", { hasText: /Ribbon|Knotted rope/ });
  await page.keyboard.down("x");
  await now.getByText("Ribbon").waitFor();
  assert.equal(await now.textContent(), "Ribbon");
  await page.keyboard.up("x");
  await now.getByText("Knotted rope").waitFor();
  assert.equal(await now.textContent(), "Knotted rope");
});

test("Undo while the other one was looked at left the person in it.", inBrowser, async (t) => {
  const page = await compareKites(t);
  await page.getByRole("radio", { name: "Knotted rope" }).click();
  await page.getByRole("radio", { name: "Off" }).click();
  await page.keyboard.down("x");
  await page.locator(".slot-b[aria-pressed=true]").waitFor();
  await page.keyboard.press("Control+z");
  await page.locator(".slot-a[aria-pressed=true]").waitFor();
  await page.keyboard.up("x");
  await page.evaluate(async () => {
    for (let frame = 0; frame < 2; frame += 1) {
      await new Promise((drawn) => requestAnimationFrame(drawn));
    }
  });
  assert.equal(await page.locator(".slot-a").getAttribute("aria-pressed"), "true");
});

test("The other one stayed when the browser took the touch away.", inBrowser, async (t) => {
  const page = await compareKites(t);
  await page.getByRole("radio", { name: "Knotted rope" }).click();
  const hold = page.locator(".compare-keys .button").first();
  await hold.dispatchEvent("pointerdown");
  await page.locator(".slot-b[aria-pressed=true]").waitFor();
  await hold.dispatchEvent("pointercancel");
  await page.locator(".slot-a[aria-pressed=true]").waitFor();
  const now = page.locator(".row [aria-checked=true]", { hasText: /Ribbon|Knotted rope/ });
  assert.equal(await now.textContent(), "Knotted rope");
});

test("Undo by key left a value among the changed ones.", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 1 });
  await page.getByRole("slider", { name: "Value 1", exact: true }).focus();
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  await page.locator(".finder .button").click();
  assert.ok(await page.locator(".list-empty").isHidden());
  await page.keyboard.press("Control+z");
  await page.locator(".list-empty").waitFor();
});

test("Among the changed values stood one that was back at its start.", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 1 });
  const slider = page.getByRole("slider", { name: "Value 1", exact: true });
  const none = page.locator(".list-empty");
  const staysInUse = async (): Promise<void> => {
    await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(drawn)));
    assert.ok(await slider.isVisible());
  };
  await slider.focus();
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  await page.locator(".finder .button").click();
  await page.keyboard.press("b");
  await page.locator(".slot-b").click();
  await none.waitFor();
  await page.locator(".slot-a").click();
  await slider.waitFor();

  const { x, y, width, height } = (await slider.boundingBox()) ?? assert.fail("no slider");
  const start = x + width / 2;
  const middle = y + height / 2;
  await page.mouse.move(start + width / 5, middle);
  await page.mouse.down();
  for (const place of [start, start + width / 4, start]) {
    await page.mouse.move(place, middle);
    await staysInUse();
  }
  assert.equal(await slider.getAttribute("aria-valuenow"), "5");
  await page.mouse.up();
  await none.waitFor();

  for (const leave of [() => page.keyboard.press("Tab"), () => page.mouse.click(5, 5)]) {
    await page.keyboard.press("Control+z");
    await slider.focus();
    await page.keyboard.press("Delete");
    await staysInUse();
    await leave();
    await none.waitFor();
  }

  await page.keyboard.press("Control+z");
  await page.getByRole("button", { name: "Reset Value 1 to 5" }).click();
  await none.waitFor();
});

test("A row of its own showed the start from before startHere.", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 1 });
  const seen = await page.evaluate(() => {
    const panel: import("./tuning-panel.ts").ValuePanel = Reflect.get(globalThis, "panel");
    const parts: typeof import("./index.ts") & { screen: PartsScreen } = Reflect.get(
      globalThis,
      "parts",
    );
    const spot = { subject: "Stapler", id: "Value 1" };
    const book = new parts.ValueBook([panel.valuesOf("Stapler")]);
    const { node, show } = parts.valueRow(parts.screen, { book, spot });
    book.onChange(show);
    book.set(spot, 8);
    book.startHere("Stapler");
    const back = node.querySelector<HTMLElement>(".row-back");
    const notch = node.querySelector<HTMLElement>(".slider-start");
    return [back?.title, back?.textContent, notch?.style.left];
  });
  assert.deepEqual(seen, ["Reset Value 1 to 8", "8", "80%"]);
});

test(
  "After its tooltip was seen, Reset was written anew with every change.",
  inBrowser,
  async (t) => {
    const page = await openPanel(t, { count: 1 });
    const slider = page.locator(".row-number [tabindex='0']").first();
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    const back = page.getByRole("button", { name: "Reset Value 1 to 5" }).first();
    const tip = page.locator(".tip:visible");
    await back.hover();
    await tip.getByText("Reset Value 1 to 5").waitFor();
    await page.mouse.move(1, 1);
    await tip.waitFor({ state: "detached" });
    const words = await back.evaluateHandle((key) => key.querySelector("span")?.firstChild);
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    const isSame = await back.evaluate(
      (key, before) => before instanceof Text && key.querySelector("span")?.firstChild === before,
      words,
    );
    assert.equal(isSame, true);
  },
);

test("a color on auto shows the one it follows, and stays on auto", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 1 });
  await page.evaluate(() => {
    const { screen, ValueBook, valueRow }: typeof import("./index.ts") & { screen: PartsScreen } =
      Reflect.get(globalThis, "parts");
    const color = { kind: "color", label: "Paint", group: "All", auto: "#0aa0aa" } as const;
    const paint = { ...color, start: "auto", now: "auto" };
    const book = new ValueBook([
      { format: "values", version: 1, subject: "Kite", values: { paint } },
    ]);
    const spot = { subject: "Kite", id: "paint" };
    const { node, show } = valueRow(screen, { book, spot });
    book.onChange(show);
    show();
    screen.root.append(node);
    Object.assign(globalThis, { paintNow: () => book.now(spot) });
  });
  const written = page.getByLabel("Paint as a written color");
  const seen = async (): Promise<unknown[]> => [
    await written.inputValue(),
    await page.evaluate("paintNow()"),
  ];
  assert.deepEqual(await seen(), ["#0aa0aa", "auto"]);
  await written.focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await seen(), ["#0aa0aa", "auto"]);
  for (const [words, setting] of [
    ["#ff0000", "#ff0000"],
    ["auto", "auto"],
  ] as const) {
    await written.fill(words);
    await page.keyboard.press("Enter");
    assert.deepEqual(await seen(), [setting === "auto" ? "#0aa0aa" : setting, setting]);
  }
});

test("a game can turn the panel, and hears where it stands", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 2 });
  const [box] = await boxes(page, ".value-panel");
  const seen = await page.evaluate(() => {
    const panel: import("./tuning-panel.ts").ValuePanel = Reflect.get(globalThis, "panel");
    const happened: string[] = Reflect.get(globalThis, "happened");
    const after = (act: () => void) => {
      happened.length = 0;
      act();
      return [panel.subject, panel.slot, panel.covers, happened.join()];
    };
    const box = { left: 300, right: 400, top: 300, bottom: 400 };
    const part = { title: "One", subject: "Stapler", ids: ["Value 1"] };
    return [
      after(() => panel.turnTo("Toaster")),
      after(() => panel.use("Toaster", "B")),
      after(() => panel.close()),
      after(() => panel.showPart(part, [box])),
      after(() => panel.open()),
    ];
  });
  const wide = 1366 - (box?.left ?? 0);
  assert.ok(wide > 200, `${wide} pixels`);
  assert.deepEqual(seen, [
    ["Toaster", "A", wide, "arranged"],
    ["Toaster", "B", wide, "Toaster"],
    ["Toaster", "B", 0, "arranged"],
    ["Stapler", "A", 0, "arranged"],
    ["Stapler", "A", wide, "arranged"],
  ]);
});

test("a row needs no screen, only a way to its styles", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 1 });
  const display = await page.evaluate(async () => {
    const panel: import("./tuning-panel.ts").ValuePanel = Reflect.get(globalThis, "panel");
    const { ValueBook, valueRow }: typeof import("./index.ts") = Reflect.get(globalThis, "parts");
    const host = document.createElement("div");
    const root = host.attachShadow({ mode: "closed" });
    const worn: Promise<Event>[] = [];
    const wear = (href: string): void => {
      const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href });
      worn.push(new Promise((resolve) => link.addEventListener("load", resolve)));
      root.append(link);
    };
    const book = new ValueBook([panel.valuesOf("Stapler")]);
    const row = valueRow({ wear }, { book, spot: { subject: "Stapler", id: "Value 1" } });
    root.append(row.node);
    document.body.append(host);
    await Promise.all(worn);
    return getComputedStyle(row.node).display;
  });
  assert.equal(display, "grid");
});
