import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { after, type TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import { offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}`);

async function openTable(t: TestContext, scale?: number): Promise<Page> {
  const page = await openPage(t, { width: 1366, height: 768, scale });
  await page.locator(".pane:not([data-loading])").nth(2).waitFor();
  return page;
}

const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600">
  <rect width="400" height="600" fill="#d8dcd0"/><circle cx="200" cy="300" r="90" fill="#223"/></svg>`;
const legs = drawing.replace(
  /<circle.*\/>/,
  '<path d="M80 600V200H320V600H240V300H160V600Z" fill="#223"/>',
);
let isDown = false;
const anotherSite = createServer(({ url }, response) => {
  if (url !== "/closed.svg") {
    response.setHeader("access-control-allow-origin", "*");
  }
  response.writeHead(isDown ? 503 : 200, { "content-type": "image/svg+xml" });
  response.end(isDown ? "" : url === "/legs.svg" ? legs : drawing);
});
if (!inBrowser.skip) {
  await once(anotherSite.listen(0, "127.0.0.1"), "listening");
}
after(() => anotherSite.close());

interface Asked {
  readonly picture: string;
  readonly look?: string;
  readonly bare?: string;
  readonly overscroll?: string;
}
const addressOf = (picture: string): string =>
  `http://127.0.0.1:${(anotherSite.address() as AddressInfo).port}/${picture}`;
async function openPicture(t: TestContext, { picture, ...asked }: Asked): Promise<Page> {
  const address = `fixtures/one-image.html?${new URLSearchParams({ ...asked })}`;
  const page = await openPage(t, { width: 1366, height: 768, page: address });
  await page.waitForFunction(() => Reflect.has(globalThis, "showPicture"));
  await page.evaluate((one) => Reflect.get(globalThis, "showPicture")(one), addressOf(picture));
  return page;
}
const sizes = (page: Page): Promise<number[]> =>
  page
    .locator(".pane img")
    .evaluateAll((all) => all.map((one) => Number.parseFloat((one as HTMLElement).style.width)));

test("coming closer to one picture comes closer to all, at the same spot", inBrowser, async (t) => {
  const page = await openTable(t);
  const before = await sizes(page);
  assert.equal(before.length, 3);
  await page.locator(".pane").first().hover();
  await page.mouse.wheel(0, -400);
  const after = await sizes(page);
  assert.ok(
    after.every((size) => size > (before[0] ?? 0) * 1.5),
    after.join(),
  );
  assert.ok(Math.max(...after) - Math.min(...after) < 1, "all by the same");
  await page.getByRole("button", { name: "Whole" }).click();
  assert.deepEqual(await sizes(page), before);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(
    `the letter of the chosen picture is the inverse of the others, ${colorScheme}`,
    inBrowser,
    async (t) => {
      const page = await openTable(t);
      await page.emulateMedia({ colorScheme });
      const colorsOf = (place: string): Promise<string[]> =>
        page
          .locator(place)
          .first()
          .evaluate((one) => {
            const { color, backgroundColor } = getComputedStyle(one);
            return [color, backgroundColor];
          });
      const chosen = await colorsOf(".pane.chosen figcaption b");
      const other = await colorsOf(".pane:not(.chosen) figcaption");
      assert.deepEqual(chosen, other.toReversed());
    },
  );
}

test("every way to look changes what is seen, and the picture comes back", inBrowser, async (t) => {
  const page = await openTable(t);
  const seen = async (): Promise<string> =>
    (await page.locator(".pane").first().screenshot()).toString("base64");
  const plain = await seen();
  const looks = new Set([plain]);
  for (const name of ["Squint", "Silhouette", "Repeat"]) {
    await page.getByRole("radio", { name }).click();
    await page.locator(`.pane[data-lens="${name.toLowerCase()}"]`).first().waitFor();
    looks.add(await seen());
  }
  assert.equal(looks.size, 4);
  await page.getByRole("radio", { name: "Picture" }).click();
  assert.equal(await seen(), plain);
});

test("a click chooses a picture, unless a spot is asked for", inBrowser, async (t) => {
  const page = await openTable(t);
  const chosen = page.locator(".pane.chosen b");
  await page.locator(".pane").nth(2).click();
  assert.equal(await chosen.textContent(), "C");
  await page.getByRole("button", { name: "Same spot" }).click();
  for (const pane of [0, 1, 2]) {
    await page.locator(".pane").nth(pane).click();
  }
  await page.locator(".table[data-matched]").waitFor();
  assert.equal(await chosen.textContent(), "C");
});

test("with the colors of the system, the chosen picture keeps its frame", inBrowser, async (t) => {
  const page = await openTable(t);
  await page.locator(".pane").nth(1).click();
  await page.emulateMedia({ forcedColors: "active" });
  const frame = await page
    .locator(".pane.chosen")
    .evaluate((pane) => getComputedStyle(pane, "::after").outlineStyle);
  assert.equal(frame, "solid");
});

test("the keyboard finds the same spot in every picture", inBrowser, async (t) => {
  const page = await openTable(t);
  const ring = page.locator(".pane").first().locator(".pane-cross");
  await page.keyboard.press("m");
  await page.keyboard.press("ArrowRight");
  const before = await ring.boundingBox();
  await page.keyboard.press("ArrowRight");
  const now = await ring.boundingBox();
  assert.ok(before && now && now.x > before.x, "the ring moves");
  for (let picture = 0; picture < 3; picture += 1) {
    await page.keyboard.press("Enter");
  }
  await page.locator(".table[data-matched]").waitFor();
  assert.equal(await page.locator(".pane.chosen b").textContent(), "B");
});

test(
  "a page can ask how high the pictures are, and whether they are looked at closely",
  inBrowser,
  async (t) => {
    const page = await openPicture(t, { picture: "open.svg" });
    const ask = () =>
      page.evaluate(() => {
        const table: import("./image-comparison.ts").PictureTable = Reflect.get(
          globalThis,
          "table",
        );
        const shown = { names: ["A"], marks: new Map() };
        return [table.heightIn({ width: 300, height: 700 }, shown), table.isNear];
      });
    assert.deepEqual(await ask(), [450, false]);
    await page.locator(".pane").hover();
    await page.mouse.wheel(0, -400);
    assert.deepEqual(await ask(), [700, true], "close up, a picture takes all the room");
  },
);

test("a page can put a pin on the spot that was clicked, also close up", inBrowser, async (t) => {
  const page = await openPicture(t, { picture: "open.svg", bare: "yes" });
  assert.ok(await page.locator(".pane figcaption").isHidden(), "nothing covers the picture");
  await page.evaluate(() => Reflect.get(globalThis, "looking").put({ x: 0.3, y: 0.3, zoom: 3 }));
  const box = (await page.locator(".pane").boundingBox()) as DOMRect;
  const hand = { x: Math.round(box.x + box.width / 3), y: Math.round(box.y + box.height / 4) };
  await page.mouse.click(hand.x, hand.y);
  const [pin, beside] = await page.evaluate(() => {
    const table: import("./image-comparison.ts").PictureTable = Reflect.get(globalThis, "table");
    const { x, y } = Reflect.get(globalThis, "spot");
    const pinned = table.placeOf("A", { x, y });
    return [
      pinned && [Math.round(pinned.x), Math.round(pinned.y)],
      table.placeOf("A", { x: 1, y }),
    ];
  });
  assert.deepEqual(pin, [hand.x, hand.y]);
  assert.equal(beside, undefined, "a spot that is not seen has no place");
});

for (const [overscroll, wanted, wantedInWhole] of [
  ["", [0, 0], [0.5, 0.5]],
  ["yes", [0.5, 0.5], [0, 0]],
] as const) {
  test(`a drag brings the corner of a picture to ${wanted} of its window`, inBrowser, async (t) => {
    const page = await openPicture(t, {
      picture: "open.svg",
      bare: "yes",
      ...(overscroll && { overscroll }),
    });
    const corner = () =>
      page.evaluate(() => {
        const pane = document.querySelector("[data-screen]")?.shadowRoot?.querySelector(".pane");
        const [frame, picture] = [pane, pane?.querySelector("canvas")].map(
          (one) => one?.getBoundingClientRect() ?? new DOMRect(),
        ) as [DOMRect, DOMRect];
        return [
          (picture.left - frame.left) / frame.width,
          (picture.top - frame.top) / frame.height,
        ].map((share) => Number(share.toFixed(2)));
      });
    await page.evaluate(() => Reflect.get(globalThis, "looking").put({ x: 0.5, y: 0.5, zoom: 6 }));
    const { x, y, width, height } = (await page.locator(".pane").boundingBox()) as DOMRect;
    const middle = { x: x + width / 2, y: y + height / 2 };
    const drag = async (): Promise<void> => {
      await page.mouse.move(middle.x, middle.y);
      await page.mouse.down();
      await page.mouse.move(middle.x + 9999, middle.y + 9999, { steps: 2 });
      await page.mouse.up();
    };
    const goal = (): Promise<number[]> =>
      page.evaluate(() => {
        const { x: across, y: down } = Reflect.get(globalThis, "looking").goal;
        return [across, down];
      });
    await drag();
    assert.deepEqual(await corner(), wanted);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.wheel(0, 4000);
    assert.deepEqual(await goal(), [0.5, 0.5], "the whole picture is in the middle again");
    await drag();
    assert.deepEqual(await goal(), wantedInWhole, "the whole picture moves as far as it may");
  });
}

test(
  "a picture comes in the copy that fits, and in a larger one close up",
  inBrowser,
  async (t) => {
    const page = await openPicture(t, { picture: "open.svg" });
    await page.evaluate((address) => {
      const table: import("./image-comparison.ts").PictureTable = Reflect.get(globalThis, "table");
      const copies = [600, 4000].map((width) => ({ address: `${address}?width=${width}`, width }));
      table.hang("copies", [{ name: "A", address, width: 400, height: 600, copies }]);
      table.show({ names: ["A"], marks: new Map() });
    }, addressOf("open.svg"));
    const fetched: string[] = [];
    page.on("request", (request) => fetched.push(new URL(request.url()).search));
    const image = await page.locator(".pane img").elementHandle();
    const shown = (width: number) =>
      page.waitForFunction(
        ([seen, end]) => (seen as HTMLImageElement).currentSrc.endsWith(end as string),
        [image, `width=${width}`],
      );
    await shown(600);
    await page.locator(".pane").hover();
    await page.mouse.wheel(0, -1200);
    await shown(4000);
    assert.equal(fetched.at(-1), "?width=4000");
  },
);

test("A picture with copies was loaded again and again while it rested.", inBrowser, async (t) => {
  const page = await openPicture(t, { picture: "open.svg" });
  const loads = await page.evaluate(async (address) => {
    const table: import("./image-comparison.ts").PictureTable = Reflect.get(globalThis, "table");
    const copies = [{ address: `${address}?width=600`, width: 600 }];
    table.hang("copies", [{ name: "A", address, width: 400, height: 600, copies }]);
    table.show({ names: ["A"], marks: new Map() });
    let count = 0;
    table.node.addEventListener("load", () => (count += 1), { capture: true });
    const pause = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));
    while (count === 0) {
      await pause(20);
    }
    await pause(1000);
    const settled = count;
    await pause(1000);
    return count - settled;
  }, addressOf("open.svg"));
  assert.equal(loads, 0);
});

test("A picture that was added to a known set was not on the table.", inBrowser, async (t) => {
  const page = await openPicture(t, { picture: "open.svg" });
  const hang = (pictures: Readonly<Record<string, string>>): Promise<string[]> =>
    page.evaluate((given) => {
      const table: import("./image-comparison.ts").PictureTable = Reflect.get(globalThis, "table");
      const names = Object.keys(given);
      const before = [...table.node.querySelectorAll(".pane")];
      table.hang(
        "one",
        names.map((name) => ({ name, address: given[name] ?? "", width: 400, height: 600 })),
      );
      table.show({ names, marks: new Map() });
      return [...table.node.querySelectorAll(".pane")].map((pane) => {
        const file = pane.querySelector("img")?.src.split("/").at(-1);
        return `${file}${before.includes(pane) ? " as before" : ""}`;
      });
    }, pictures);
  const open = addressOf("open.svg");
  const closed = addressOf("closed.svg");
  assert.deepEqual(await hang({ A: open, B: closed }), ["open.svg as before", "closed.svg"]);
  assert.deepEqual(await hang({ A: closed }), ["closed.svg"], "another file for A");
});

test("a lens that turns things lets a drag turn them from afar", inBrowser, async (t) => {
  const page = await openPicture(t, { picture: "open.svg" });
  const ask = (turns: boolean) =>
    page.evaluate((isTurning) => {
      const table: import("./image-comparison.ts").PictureTable = Reflect.get(globalThis, "table");
      const looking: import("./pan-zoom.ts").Looking = Reflect.get(globalThis, "looking");
      table.wear({ id: "ball", words: "Ball", help: "", turns: isTurning });
      looking.slide(0.2, -0.1);
      const { x, y, zoom } = looking.goal;
      return [x, y, zoom].map((one) => Number(one.toFixed(3)));
    }, turns);
  assert.deepEqual(await ask(false), [0.5, 0.5, 1], "a whole picture stays in its place");
  assert.deepEqual(await ask(true), [0.7, 0.4, 1]);
  const pane = page.locator(".pane");
  const { width, height } = (await pane.boundingBox()) as DOMRect;
  assert.ok(Math.abs(width / height - 1.4) < 0.01, "all of them get the same window");
  await pane.dragTo(pane, { targetPosition: { x: width / 4, y: height / 2 } });
  const turned = await page.evaluate(() => Reflect.get(globalThis, "looking").goal.x);
  assert.ok(turned > 0.75, String(turned));
  assert.deepEqual(await ask(false), [0.5, 0.5, 1], "another lens starts again");
});

test(
  "The words on the button of a picture that did not load did nothing.",
  inBrowser,
  async (t) => {
    isDown = true;
    const page = await openPicture(t, { picture: "open.svg" });
    const again = page.getByRole("button", { name: "Try again" });
    await again.waitFor();
    isDown = false;
    await again.getByText("Try again").click();
    await page.locator(".pane canvas").waitFor();
    assert.ok(await again.isHidden());
    assert.equal(await page.locator(".pane.chosen").count(), 0);
  },
);

test(
  "A picture from another site had no silhouette, and nobody was told.",
  inBrowser,
  async (t) => {
    const open = await openPicture(t, { picture: "open.svg" });
    await open.locator(".pane canvas").waitFor();
    assert.ok(await open.locator(".pane-no-lens").isHidden());
    const closed = await openPicture(t, { picture: "closed.svg" });
    await closed.getByText("Silhouette cannot be shown for this picture.").waitFor();
    const width = await closed
      .locator(".pane img")
      .evaluate((one: HTMLImageElement) => one.naturalWidth);
    assert.equal(width, 400, "the picture itself is there");
  },
);

test(
  "A silhouette had wrong colors when the look named them in another way.",
  inBrowser,
  async (t) => {
    const picture = "open.svg";
    for (const look of [
      "--cap: white; --slot: rgb(0 60 120)",
      "--cap: #fff; --slot: color-mix(in srgb, #003c78, #003c78)",
    ]) {
      const page = await openPicture(t, { picture, look });
      const colors = await page.locator(".pane canvas").evaluate((canvas: HTMLCanvasElement) => {
        const pen = canvas.getContext("2d");
        const middle = [canvas.width / 2, canvas.height / 2] as const;
        return [[0, 0] as const, middle].map(([x, y]) => [
          ...(pen?.getImageData(x, y, 1, 1).data ?? []),
        ]);
      });
      assert.deepEqual(colors, [
        [255, 255, 255, 255],
        [0, 60, 120, 255],
      ]);
    }
  },
);

test("The gap between two legs that reach the lower edge was filled.", inBrowser, async (t) => {
  const page = await openPicture(t, { picture: "legs.svg", look: "--cap: white; --slot: black" });
  const reds = await page.locator(".pane canvas").evaluate((canvas: HTMLCanvasElement) => {
    const pen = canvas.getContext("2d");
    const places = { besideLegs: [40, 500], gap: [200, 500], leg: [120, 500], foot: [120, 599] };
    return Object.entries(places).map(([name, [x = 0, y = 0]]) => [
      name,
      pen?.getImageData(x, y, 1, 1).data[0],
    ]);
  });
  assert.deepEqual(Object.fromEntries(reds), { besideLegs: 255, gap: 255, leg: 0, foot: 0 });
});

for (const scale of [1, 1.25, 1.5, 2]) {
  test(
    `the letter of a picture is in the middle of its badge at ${scale}`,
    inBrowser,
    async (t) => {
      assert.deepEqual(await offMiddle(await openTable(t, scale)), []);
    },
  );
}
