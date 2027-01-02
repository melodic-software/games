import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { onScreen } from "@melodic-software/browser-fixtures";

import { coveredSpots } from "../node/fixtures/covered-spots.ts";
import { startReview } from "../node/fixtures/started-review.ts";

const { inBrowser, openPage } = await onScreen(import.meta.dirname);
const feedback = fileURLToPath(import.meta.resolve("@melodic-software/screen-feedback/command.ts"));

test(
  "each picture is answered on the page, and the agent hears one result",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { folder, env, nextEvent } = startReview(cleanUp, { port: 4663 });
    const command = async (...words: readonly string[]) => {
      const all = [feedback, ...words];
      const { stdout } = await promisify(execFile)(process.execPath, all, { cwd: folder, env });
      return JSON.parse(stdout);
    };
    const { data } = await nextEvent();
    cleanUp.defer(async () => void (await command("close")));
    const ends = { after: (tidy: () => Promise<void>): void => cleanUp.defer(tidy) };
    const page = await openPage(ends, { width: 1280, height: 720, page: data.address });
    await page.addInitScript(() => {
      const { attachShadow } = Element.prototype;
      Element.prototype.attachShadow = function (options) {
        return attachShadow.call(this, { ...options, mode: "open" });
      };
    });
    await page.reload();
    const tool = page.locator("[data-screen-feedback]");
    const press = (name: string | RegExp): Promise<void> =>
      tool.getByRole("button", { name }).first().click();
    const choose = (option: string): Promise<void> =>
      tool.locator("label").filter({ hasText: option }).first().click();
    const shows = (name: string): Promise<void> =>
      page.locator("[data-screen]").getByRole("heading", { level: 1, name }).waitFor();

    for (const [width, height] of [
      [1920, 1000],
      [800, 900],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await tool.getByText("Is this change right?").waitFor();
      await shows("Front door");
      await page.locator(".pane:not([data-loading]) img").nth(1).waitFor();
      assert.deepEqual([width, ...(await coveredSpots(page))], [width, 0, 0]);
    }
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
