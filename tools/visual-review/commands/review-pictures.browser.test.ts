import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import { copyWithTools } from "@melodic-software/local-web-server/working-copy.ts";

import { coveredControls, coveredSpots, unreachableSpots } from "../node/fixtures/covered-spots.ts";
import { startReview } from "../node/fixtures/started-review.ts";

const { inBrowser, openPage } = await onScreen(import.meta.dirname);
const feedback = fileURLToPath(import.meta.resolve("@melodic-software/screen-feedback/command.ts"));

async function openReview(
  cleanUp: AsyncDisposableStack,
  given: Parameters<typeof startReview>[1],
  { isClosed = false, beforeOpen = (): void => undefined } = {},
) {
  const { folder, env, nextEvent } = startReview(cleanUp, given);
  const command = async (...words: readonly string[]) => {
    const all = [feedback, ...words];
    const { stdout } = await promisify(execFile)(process.execPath, all, { cwd: folder, env });
    return JSON.parse(stdout);
  };
  const { data } = await nextEvent();
  cleanUp.defer(async () => void (await command("close")));
  beforeOpen();
  const ends = { after: (tidy: () => Promise<void>): void => cleanUp.defer(tidy) };
  const page = await openPage(ends, { width: 1280, height: 720, page: data.address });
  await page.addInitScript((isToolClosed) => {
    const { attachShadow } = Element.prototype;
    const roots: ShadowRoot[] = [];
    Object.assign(globalThis, { roots });
    Element.prototype.attachShadow = function (options) {
      const isTool = this.hasAttribute("data-screen-feedback");
      const mode = isTool && isToolClosed ? "closed" : "open";
      const root = attachShadow.call(this, { ...options, mode });
      roots.push(root);
      return root;
    };
  }, isClosed);
  await page.reload();
  const tool = page.locator("[data-screen-feedback]");
  return {
    data,
    command,
    page,
    tool,
    press: (name: string | RegExp): Promise<void> =>
      tool.getByRole("button", { name }).first().click(),
    choose: (option: string): Promise<void> =>
      tool.locator("label").filter({ hasText: option }).first().click(),
    shows: (name: string): Promise<void> =>
      page.locator("[data-screen]").getByRole("heading", { level: 1, name }).waitFor(),
    hasPictures: (count: number): Promise<unknown> =>
      page.waitForFunction(
        (wanted) => document.querySelectorAll(".pane:not([data-loading]) img").length === wanted,
        count,
      ),
  };
}

test(
  "each picture is answered on the page, and the agent hears one result",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const review = await openReview(cleanUp, { port: 4663 });
    const { data, command, page, tool, press, choose, shows } = review;

    await tool.getByText("You can also mark a spot").waitFor();
    await shows("Front door");
    await choose("Approve");
    await press("Next");
    await shows("garden/gate");
    assert.equal(await tool.getByText("Open the page").isVisible(), false);
    assert.equal(await page.getByRole("button", { name: "Previous" }).isVisible(), false);
    await choose("Request changes");
    await press("Next");
    await tool.getByRole("textbox").first().fill("The gate is too dark.");
    await press("Next");
    await shows("lamp");
    await choose("Approve");
    await press("Next");
    await shows("window");
    await choose("Approve");
    await press("Next");
    await tool.getByText("Check before you send").waitFor();
    await press(/^Send/);
    await tool.getByText("Sent. Thank you.").waitFor();

    const { batches } = await command("listen", "--timeout", "10");
    const [response] = batches.flatMap(({ responses = [] }) => responses);
    assert.deepEqual(response, {
      request: data.request,
      isFinished: true,
      answers: [
        { question: "1-door", answer: "approve" },
        { question: "2-garden-gate", answer: "request-changes", text: "The gate is too dark." },
        { question: "3-lamp", answer: "approve" },
        { question: "4-window", answer: "approve" },
      ],
    });
  },
);

const pixelsOf = (page: Page, file: string, colors: readonly string[]): Promise<number[]> =>
  page.evaluate(
    async ([content, wanted]) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.fromBase64(content)]));
      const pen = new OffscreenCanvas(picture.width, picture.height).getContext("2d");
      pen?.drawImage(picture, 0, 0);
      const { data } = pen?.getImageData(0, 0, picture.width, picture.height) ?? { data: [] };
      const count = new Map<string, number>();
      for (let at = 0; at < data.length; at += 4) {
        const color = `${data[at]} ${data[at + 1]} ${data[at + 2]}`;
        count.set(color, (count.get(color) ?? 0) + 1);
      }
      return wanted.map((color) => count.get(color) ?? 0);
    },
    [readFileSync(file).toString("base64"), colors] as const,
  );

test(
  "a marked spot brings a screenshot with both pictures, and a reload stays at its change",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const review = await openReview(cleanUp, { port: 4670 });
    const { command, page, tool, press, shows, hasPictures } = review;
    await shows("Front door");
    await hasPictures(2);
    await press("Point");
    await page.locator(".pane img").last().click();
    await page.keyboard.type("Too bright.");
    const add = tool.locator("button").filter({ hasText: /^Add/ }).first();
    await add.click();
    await add.waitFor({ state: "hidden" });

    const { store } = await command("comments");
    const files = readdirSync(join(store, "files"), { recursive: true, encoding: "utf8" });
    const unmarked = files.find((file) => basename(file) === "page.png") ?? assert.fail();
    const teal = "0 128 128";
    const peru = "205 133 63";
    const pixels = await pixelsOf(page, join(store, "files", unmarked), [teal, peru]);
    assert.ok(Math.min(...pixels) > 50_000, `before and after: ${pixels.join(", ")}`);

    await page.reload();
    await tool.getByText("1/4").waitFor();
    await shows("Front door");
  },
);

test("an answer that lacks its words is asked for again after a reload", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, tool, choose, press } = await openReview(cleanUp, { port: 4671 });
  await choose("Request changes");
  await press("Next");
  await tool.getByText("needs a few words").waitFor();
  await page.reload();
  await tool.getByText("1/4").waitFor();
  const field = tool.getByPlaceholder("In your own words");
  assert.equal(await field.isVisible(), true, "the field for the words is open");
});

for (const [port, width, height] of [
  [4666, 1920, 1000],
  [4667, 1280, 720],
  [4668, 800, 900],
  [4669, 700, 900],
] as const) {
  test(
    `at ${width} x ${height} no spot of a picture stays under the feedback tool`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const title = "The bell beside the front door is made of brass, not of iron";
      const area = { x: 1100, y: 100, width: 60, height: 40 };
      const changes = [
        { picture: "door", title, area },
        { picture: "lamp", area },
      ] satisfies Parameters<typeof startReview>[1]["changes"];
      const review = await openReview(cleanUp, { port, changes });
      const { page, press, choose, tool, hasPictures } = review;
      await page.setViewportSize({ width, height });
      await page.reload();
      await tool.getByText("You can also mark a spot").waitFor();
      await hasPictures(2);
      assert.deepEqual(await coveredSpots(page), [0, 0], "while it asks");
      assert.deepEqual(await unreachableSpots(page), [0, 0], "while it asks");
      await choose("Request changes");
      await press("Next");
      await tool.getByRole("textbox").first().waitFor();
      assert.deepEqual(await unreachableSpots(page), [0, 0], "while a person writes");
      assert.deepEqual(await coveredControls(page), [], "while a person writes");
    },
  );
}

test(
  "the page works when the working copy it came from is gone before it is opened",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { root } = copyWithTools(cleanUp, "tools/visual-review", "tools/screen-feedback");
    const { data, command, page, tool, press, choose, shows, hasPictures } = await openReview(
      cleanUp,
      { port: 4664, root },
      { beforeOpen: () => rmSync(root, { recursive: true }) },
    );
    await shows("Front door");
    await hasPictures(2);
    await page.reload();
    for (const next of ["garden/gate", "lamp", "window"]) {
      await choose("Approve");
      await press("Next");
      await shows(next);
    }
    await choose("Approve");
    await press("Next");
    await press(/^Send/);
    await tool.getByText("Sent. Thank you.").waitFor();
    const { batches } = await command("listen", "--timeout", "10");
    const [response] = batches.flatMap(({ responses = [] }) => responses);
    assert.deepEqual(
      [response.request, response.isFinished, response.answers.length],
      [data.request, true, 4],
    );
  },
);

test(
  "letters written in an answer stay there, and act on the pictures once the answer is given",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, shows, hasPictures } = await openReview(
      cleanUp,
      { port: 4665 },
      { isClosed: true },
    );
    const inTool = async (selector: string, text = "") => {
      const found = await page.waitForFunction(
        ([wanted, words]) => {
          const roots: ShadowRoot[] = Reflect.get(globalThis, "roots");
          return roots
            .filter(({ mode }) => mode === "closed")
            .flatMap((root) => [...root.querySelectorAll<HTMLInputElement>(wanted)])
            .find((one) => one.checkVisibility() && one.textContent.includes(words));
        },
        [selector, text] as const,
      );
      return found.asElement() ?? assert.fail(selector);
    };
    const pressed = async (key: string, count: number): Promise<void> => {
      await page.keyboard.press(key);
      await hasPictures(count);
    };
    await shows("Front door");
    await hasPictures(2);
    await pressed("t", 1);
    await pressed("s", 2);
    await (await inTool("label", "Request changes")).click();
    const field = await inTool("textarea");
    await field.focus();
    const written = "The gate is too dark, zoom + 10 - 2 steps";
    await page.keyboard.type(written);
    assert.equal(await field.inputValue(), written);
    await hasPictures(2);
    await page.keyboard.press("Enter");
    await shows("garden/gate");
    await hasPictures(2);
    await pressed("t", 1);
    await pressed("s", 2);
  },
);
