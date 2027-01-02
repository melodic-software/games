import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { onScreen } from "@melodic-software/browser-fixtures";

import { askedAbout } from "../core/review.ts";
import { coveredControls, coveredSpots, unreachableSpots } from "../node/fixtures/covered-spots.ts";
import { startReview } from "../node/fixtures/started-review.ts";
import { copyWorkingCopy } from "../node/fixtures/working-copy.ts";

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

test("the link leads to the question that is open, also halfway", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { data, page, press, choose, shows } = await openReview(cleanUp, { port: 4670 });
  await shows("Front door");
  await choose("Approve");
  await press("Next");
  await shows("garden/gate");
  await page.route("**/review", async (route) => {
    await page.waitForFunction(
      (attribute) => document.documentElement.getAttribute(attribute) === "2",
      askedAbout,
    );
    await route.continue();
  });
  await page.goto("about:blank");
  await page.goto(data.address);
  await shows("garden/gate");
  assert.equal(new URL(page.url()).hash, "#/garden%2Fgate");
});

test(
  "the page works when the working copy it came from is gone before it is opened",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const root = copyWorkingCopy(cleanUp);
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
