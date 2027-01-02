import assert from "node:assert/strict";
import { once } from "node:events";
import { utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { type AddressInfo, createServer as createTarget } from "node:net";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import type { Frame, Page } from "playwright-core";

import {
  boxesOf,
  engines,
  inBrowser,
  openPage,
  openRoundPage,
  press,
  viewOf,
} from "../../node/fixtures/open-round.ts";
import {
  allWays,
  endlessPage,
  grabbingPage,
  harborPage,
  movingPage,
  pageWithPicture,
  reloadingPage,
  roundOfPages,
  swallowingPage,
  tellingPage,
  thiefPage,
  type Way,
} from "../../node/fixtures/small-pages.ts";
import { smallRound } from "../../node/fixtures/small-round.ts";
import { freePort, openPracticeRound } from "../../node/fixtures/temporary-round.ts";

type Engine = keyof typeof engines;
const usualWindow = 1280;
const titled = (title: string): string => `<!doctype html><title>${title}</title><h1>${title}</h1>`;

async function serve(t: TestContext, content: (url: string) => string): Promise<string> {
  const server = createServer(({ url = "" }, response) => {
    response.setHeader("content-type", "text/html").end(content(url));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

async function openPages(t: TestContext, other: string, engine?: Engine) {
  let page: Page | undefined;
  t.after(() => page?.close());
  const round = openPracticeRound(roundOfPages());
  round.put(join(round.folder, "pages/harbor.html"), harborPage);
  round.put(join(round.folder, "pages/other.html"), other);
  const port = String(await freePort());
  const tool = `http://127.0.0.1:${port}/`;
  await round.start("--port", port);
  page = await openPage(t, tool, engine && engines[engine]);
  return { page, round, tool, port };
}
async function openUnguarded(t: TestContext, content: string, engine: Engine): Promise<Page> {
  const address = await serve(t, (url) =>
    url === "/page" ? content : '<iframe sandbox="allow-scripts" src="/page"></iframe>',
  );
  return engines[engine].openPage(t, { width: 800, height: 600, page: address });
}

async function untilFrameGetsPointer(page: Page, frame: Frame): Promise<void> {
  const isReached = frame.waitForFunction(() => {
    const { dataset } = document.documentElement;
    globalThis.onpointermove = () => {
      dataset["reached"] = "yes";
    };
    return dataset["reached"];
  });
  for (let step = 0; !(await Promise.race([isReached, page.waitForTimeout(50)])); step += 1) {
    await page.mouse.move(600 + (step % 2), 400);
  }
}
const enlargedFrame = async (page: Page): Promise<Frame> => {
  const frame = await (await page.waitForSelector(".enlarged iframe")).contentFrame();
  assert.ok(frame);
  return frame;
};
const holdsFocus = (page: Page): Promise<string> =>
  page.evaluate(
    () => document.querySelector("[data-screen]")?.shadowRoot?.activeElement?.textContent ?? "",
  );
async function hearPages(page: Page): Promise<(words: RegExp) => Promise<string>> {
  await page.evaluate(() => {
    addEventListener("message", ({ data }) => {
      document.documentElement.dataset["told"] += `${data};`;
    });
  });
  return async (words) => {
    const told = await page.waitForFunction(
      (wanted) => new RegExp(wanted).exec(document.documentElement.dataset["told"] ?? "")?.[0],
      words.source,
    );
    return String(await told.jsonValue());
  };
}
async function pressInside(page: Page, place = ".enlarged iframe"): Promise<void> {
  await page.waitForTimeout(500);
  const box = await page.locator(place).boundingBox();
  assert.ok(box);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
}

const staysOpen: Readonly<Record<"chromium" | "firefox", readonly Way[]>> = {
  chromium: [],
  firefox: ["preconnect", "webrtc"],
};
const mayBeIdleWithoutPolicy: Readonly<Record<"chromium" | "firefox", readonly Way[]>> = {
  chromium: ["preconnect"],
  firefox: ["prefetch", "webrtc"],
};

async function openTargets(t: TestContext) {
  const came = new Set<Way>();
  const open = async (way: Way) => {
    const server = createTarget((socket) => {
      came.add(way);
      socket.destroy();
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    return [way, `http://127.0.0.1:${(server.address() as AddressInfo).port}/`];
  };
  return { came, addresses: Object.fromEntries(await Promise.all(allWays.map(open))) };
}

for (const engine of ["chromium", "firefox"] as const) {
  const inEngine = { ...engines[engine].inBrowser, timeout: 60_000 };

  test(
    `${engine}: A page left its frame on a way that works without a policy.`,
    inEngine,
    async (t) => {
      const without = await openTargets(t);
      const withPolicy = await openTargets(t);
      await openUnguarded(t, thiefPage(without.addresses), engine);
      const { page } = await openPages(t, thiefPage(withPolicy.addresses), engine);
      const told = await hearPages(page);
      await press(page, "2 e");
      assert.equal(await told(/Stole: [^;]*;/), "Stole: ;");
      await page.waitForTimeout(5000);
      const idle = allWays.filter((way) => !without.came.has(way));
      t.diagnostic(`${engine} did nothing without a policy, so not shown here: ${idle.join(", ")}`);
      assert.deepEqual(
        idle.filter((way) => !mayBeIdleWithoutPolicy[engine].includes(way)),
        [],
      );
      const leftOn = [...withPolicy.came];
      assert.deepEqual(
        leftOn.filter((way) => !staysOpen[engine].includes(way)),
        [],
      );
      t.diagnostic(`${engine} left on a way that is known to be open: ${leftOn.join(", ")}`);
    },
  );

  test(
    `${engine}: A page that takes every key left no way back, or Back named a dead one.`,
    inEngine,
    async (t) => {
      const { page, round } = await openPages(t, swallowingPage, engine);
      const told = await hearPages(page);
      const back = page.getByRole("button", { name: "Back" });
      await press(page, "2 e");
      await back.getByText("Esc").waitFor();
      await page.keyboard.press("Escape");
      await page.locator(".enlarged").waitFor({ state: "hidden" });

      await page.keyboard.press("e");
      await pressInside(page);
      await press(page, "Tab Escape");
      assert.equal(await told(/Heard: Escape/), "Heard: Escape");
      assert.equal(await back.isVisible(), true);
      assert.equal(await back.getByText("Esc").isVisible(), false, "Esc is dead now");
      await page.locator(".enlarged h2").click();
      await back.getByText("Esc").waitFor();
      await page.keyboard.press("Escape");
      await page.locator(".enlarged").waitFor({ state: "hidden" });

      await page.keyboard.press("e");
      await pressInside(page);
      await back.click();
      await page.locator(".enlarged").waitFor({ state: "hidden" });
      await page.keyboard.press("y");
      await round.saved("page/other", ({ verdict }) => verdict === "yes");
    },
  );

  test(`${engine}: A page that loads itself again went blank.`, inEngine, async (t) => {
    const { page } = await openPages(t, reloadingPage, engine);
    const told = await hearPages(page);
    await press(page, "2 e");
    assert.equal(await told(/Loaded twice/), "Loaded twice");
  });
}

for (const engine of ["chromium", "firefoxApart"] as const) {
  test(`${engine}: A page with an endless loop froze the tool.`, {
    ...engines[engine].inBrowser,
    timeout: 60_000,
  }, async (t) => {
    const { page, round } = await openPages(t, endlessPage, engine);
    await press(page, "2 e");
    await page.locator(".enlarged iframe").waitFor();
    await page.waitForTimeout(1000);
    await page.keyboard.press("Escape");
    await page.locator(".enlarged").waitFor({ state: "hidden" });
    await page.keyboard.press("e");
    await pressInside(page);
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Back" }).click();
    await page.keyboard.press("y");
    await round.saved("page/other", ({ verdict }) => verdict === "yes");
    assert.deepEqual(round.verdicts(), { "page/other": "yes" });
  });
}

for (const engine of ["chromium", "firefox"] as const) {
  const inEngine = { ...engines[engine].inBrowser, timeout: 60_000 };

  test(
    `${engine}: After the program was started again with other options, an old window showed the wrong page or saved an answer for it.`,
    inEngine,
    async (t) => {
      const { page, round, port } = await openPages(t, titled("Other"), engine);
      const heading = page.frameLocator(".enlarged iframe").locator("h1");
      const gone = page.frameLocator(".enlarged iframe").getByText("This page is no longer shown");
      await round.stop();
      await round.start("--port", port);
      await press(page, "2 e");
      await heading.getByText("Other").waitFor();
      await press(page, "Escape");

      await round.stop();
      const [question] = roundOfPages().questions;
      const [harbor, other] = question.options;
      const options = [
        { ...harbor, shows: other?.shows ?? [] },
        { ...other, shows: harbor.shows },
      ];
      const swapped = roundOfPages({ questions: [{ ...question, options }] });
      writeFileSync(join(round.folder, "round.json"), JSON.stringify(swapped));
      await round.start("--port", port);
      await page.keyboard.press("e");
      await gone.waitFor();
      await press(page, "Escape y");
      const told = page.getByRole("alert");
      await told.getByText("The options have changed since this page was opened.").waitFor();
      assert.deepEqual(round.verdicts(), {});

      await told.getByRole("button", { name: "Go on here" }).click();
      await page.getByText("These answers were not saved").waitFor();
      assert.deepEqual(round.verdicts(), {}, "only the person may take it over");
      await press(page, "Escape 2 e");
      await heading.getByText("Harbor at").waitFor();
      await press(page, "Escape");

      await round.stop();
      for (const host of ["127.0.0.1", "::1"]) {
        const another = createServer((_, response) => {
          response.setHeader("content-type", "text/html").end("<h1>Another program</h1>");
        }).listen(Number(port), host);
        await once(another, "listening");
        t.after(() => {
          another.closeAllConnections();
          another.close();
        });
      }
      await page.keyboard.press("e");
      await gone.waitFor();
    },
  );

  for (const [where, to] of [
    ["to the page of another option", '"0"'],
    ["under the name of the tool", 'location.href.replace("localhost", "127.0.0.1")'],
  ] as const) {
    test(`${engine}: A page moved its frame ${where}.`, inEngine, async (t) => {
      const { page, round } = await openPages(t, movingPage(to), engine);
      await page.waitForTimeout(1000);
      round.put(join(round.folder, "pages/harbor.html"), tellingPage);
      const told = await hearPages(page);
      await press(page, "2 e");
      await told(/At: localhost/);
      await page.waitForTimeout(1500);
      const heard = await page.evaluate(() => document.documentElement.dataset["told"] ?? "");
      assert.doesNotMatch(heard, /At: 127|Harbor/);
      await page.getByRole("button", { name: "Back" }).click();
      await page.locator(".enlarged").waitFor({ state: "hidden" });
    });
  }

  test(
    `${engine}: An edited page with the same size and time was shown in its old form.`,
    inEngine,
    async (t) => {
      const { page, round } = await openPages(t, titled("Old"), engine);
      const file = join(round.folder, "pages/other.html");
      utimesSync(file, 1, 1);
      const heading = page.frameLocator(".enlarged iframe").locator("h1");
      await press(page, "2 e");
      assert.equal(await heading.textContent(), "Old");
      await press(page, "Escape e");
      assert.equal(await heading.textContent(), "Old");
      await press(page, "Escape");
      round.put(file, titled("New"));
      utimesSync(file, 1, 1);
      await page.keyboard.press("e");
      assert.equal(await heading.textContent(), "New");
    },
  );
}

const inTime = { ...inBrowser, timeout: 60_000 };

test("Another program at [::1] was shown in place of a page.", async (t) => {
  const other = createServer((_, response) => {
    response.setHeader("content-type", "text/html").end("<h1>Another program</h1>");
  }).listen(0, "::1");
  await once(other, "listening");
  t.after(() => {
    other.closeAllConnections();
    other.close();
  });
  const { port } = other.address() as AddressInfo;
  const round = openPracticeRound(roundOfPages());
  for (const name of ["harbor", "other"]) {
    round.put(join(round.folder, `pages/${name}.html`), harborPage);
  }
  await assert.rejects(round.start("--port", String(port)), /Something runs at port \d+ already/);
});

test(
  "The address of a page opened in a window of its own, where it can go anywhere.",
  inTime,
  async (t) => {
    const { page, tool } = await openPages(t, harborPage);
    await page.keyboard.press("2");
    const inside = page.locator(".page-view:visible iframe[src]");
    const opened = await page.goto((await inside.getAttribute("src")) ?? tool);
    assert.equal(opened?.status(), 403);
    assert.match((await opened?.text()) ?? "", /^This is only shown inside/);
  },
);

test("The browser did not name what a page asked for from outside.", inTime, async (t) => {
  const { page } = await openPages(t, pageWithPicture);
  const told: string[] = [];
  page.on("console", (message) => told.push(message.text()));
  await press(page, "2 e");
  await enlargedFrame(page);
  await page.waitForTimeout(500);
  assert.match(told.join("\n"), /https:\/\/picture\.example\/ship\.png/);
});

test(
  "Two pages of one option could not be told apart by the names of their buttons.",
  inTime,
  async (t) => {
    let page: Page | undefined;
    t.after(() => page?.close());
    const [question] = roundOfPages().questions;
    const [harbor, other] = question.options;
    const options = [{ ...harbor, shows: [...harbor.shows, ...(other?.shows ?? [])] }];
    const round = openPracticeRound(roundOfPages({ questions: [{ ...question, options }] }));
    for (const name of ["harbor", "other"]) {
      round.put(join(round.folder, `pages/${name}.html`), harborPage);
    }
    page = await openPage(t, await round.start());
    await page.keyboard.press("1");
    await page.getByRole("button", { name: "Enlarge The harbor" }).waitFor();
    await page.getByRole("button", { name: "Enlarge The other" }).click();
    assert.equal(await page.locator(".enlarged h2").textContent(), "The other");
  },
);

test("A page side by side took a click, a key or the focus.", inTime, async (t) => {
  const { page } = await openPages(t, grabbingPage);
  await page.keyboard.press("a");
  const harborInside = page.frameLocator(".beside .tile:first-child iframe");
  await harborInside.getByText(`Harbor at ${usualWindow}`).waitFor({ state: "attached" });
  const [harbor, other] = await boxesOf(page, ".beside .small-page");
  assert.ok(harbor && other);
  const frame = await page.locator(".beside .small-page iframe").last().boundingBox();
  assert.ok(Math.abs((frame?.width ?? 0) - (other.right - other.left)) < 1, "it fills its place");
  await page.waitForTimeout(300);
  assert.equal(await viewOf(page), "beside", "no message of a page is heard");
  assert.equal(await holdsFocus(page), await page.locator(".beside").textContent());
  const held: (string | undefined)[] = [];
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press("Tab");
    held.push(
      await page.evaluate(
        () => document.querySelector("[data-screen]")?.shadowRoot?.activeElement?.tagName,
      ),
    );
  }
  assert.ok(held.includes("BUTTON") && !held.includes("IFRAME"), held.join(", "));
  await page.mouse.click((other.left + other.right) / 2, (other.top + other.bottom) / 2);
  await page.getByRole("heading", { name: "other" }).waitFor();
  await page.keyboard.press("1");
  await page.getByRole("heading", { name: "harbor" }).waitFor();
  assert.equal(await page.locator(".pin").count(), 0);
  await page.getByText("Press the page to enlarge it.").waitFor();
});

test("There was no way back from a page that had the keys.", inTime, async (t) => {
  const { page, round } = await openPages(t, harborPage);
  await page.keyboard.press("1");
  await page.locator(".cell-1 .page-view").click();
  const frame = await enlargedFrame(page);
  await untilFrameGetsPointer(page, frame);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const box = await page.locator(".enlarged iframe").boundingBox();
  assert.ok(box && box.width === width && box.height > height * 0.9, JSON.stringify(box));
  await frame.getByRole("button", { name: "Ring the bell" }).click();
  await frame.getByText("Rang 1").waitFor();
  await page.mouse.wheel(0, 5000);
  await frame.waitForFunction(() => scrollY > 0);
  await frame.getByLabel("Ship").click();
  await page.keyboard.type("yes");
  assert.equal(await frame.getByLabel("Ship").inputValue(), "yes");

  await page.getByRole("button", { name: "Back" }).click();
  await page.locator(".enlarged").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".enlarged iframe").count(), 0);
  await page.keyboard.press("u");
  await round.saved("page/harbor", ({ verdict }) => verdict === "almost");

  await page.getByRole("button", { name: "Enlarge" }).focus();
  await page.keyboard.press("Enter");
  await (await enlargedFrame(page)).getByLabel("Ship").focus();
  await press(page, "Shift+Tab Shift+Tab");
  assert.match(await holdsFocus(page), /^Back/);
  await page.keyboard.press("Escape");
  await page.locator(".enlarged").waitFor({ state: "hidden" });
  assert.match(await holdsFocus(page), /^Enlarge/);

  await press(page, "e Escape");
  await page.locator(".enlarged").waitFor({ state: "hidden" });
  await page.keyboard.press("y");
  await round.saved("page/harbor", ({ verdict, spots }) => verdict === "yes" && !spots.length);
});

test("In a narrow window, one option had no room for its answer.", inTime, async (t) => {
  const { page: ofPages } = await openPages(t, harborPage);
  const { page: ofPictures } = await openRoundPage(t, smallRound());
  await ofPictures.getByRole("button", { name: "2. Which frog?" }).click();
  for (const page of [ofPages, ofPictures]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press("1");
    const [cell] = await boxesOf(page, ".cell");
    const parts = await boxesOf(page, ".answer, .answer .cap, .answer .field, .under-picture *");
    assert.ok(cell && cell.right - cell.left > 340, JSON.stringify(cell));
    assert.ok(parts.length > 6);
    assert.deepEqual(
      parts.filter(({ left, right }) => left < 0 || right > 390),
      [],
    );
  }
});
