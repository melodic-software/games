import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { onScreen } from "@melodic-software/browser-fixtures";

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

const out = process.env["LOOK_PICTURES"] ?? "/tmp/pictures";
mkdirSync(out, { recursive: true });
const tell = (...words: readonly unknown[]): void =>
  void process.stdout.write(`${words.join(" ")}\n`);
let port = 4700;
type Review = Awaited<ReturnType<typeof openReview>>;
const area = { x: 1100, y: 100, width: 60, height: 40 };
const title = "The bell beside the front door is made of brass, not of iron";
const changes = [
  { picture: "door", title, area },
  { picture: "lamp", area },
] satisfies Parameters<typeof startReview>[1]["changes"];
const addKey = ({ tool }: Review) => tool.locator("button").filter({ hasText: /^Add/ }).first();
async function mark(review: Review): Promise<void> {
  const box = await review.page.locator(".pane").last().boundingBox();
  await review.press("Point");
  await review.page.mouse.click(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  await addKey(review).waitFor();
  await review.page.keyboard.type("Too bright.");
}
const states: Record<
  string,
  { readonly reach: (review: Review) => Promise<void>; readonly drags: boolean }
> = {
  asks: { reach: async () => undefined, drags: true },
  "asks-details": { reach: ({ press }) => press(/^Details/), drags: true },
  words: { reach: ({ choose }) => choose("Request changes"), drags: true },
  "words-details": {
    reach: async ({ choose, press }) => {
      await choose("Request changes");
      await press(/^Details/);
    },
    drags: true,
  },
  marks: { reach: mark, drags: false },
  "marks-by-picture": {
    reach: async (review) => {
      await review.page.keyboard.press("0");
      await review.page.waitForTimeout(600);
      await review.press("Point");
      await review.page.locator(".pane img").last().click();
      await addKey(review).waitFor();
      await review.page.keyboard.type("Too bright.");
    },
    drags: false,
  },
  check: {
    reach: async ({ choose, press, shows, tool }) => {
      for (const next of ["lamp", "window", undefined]) {
        await choose("Approve");
        await press("Next");
        await (next ? shows(next) : tool.getByText("Check before you send").waitFor());
      }
    },
    drags: true,
  },
};
for (const [width, height] of [
  [1920, 1000],
  [1280, 720],
  [800, 900],
  [700, 900],
] as const) {
  for (const [name, { reach, drags }] of Object.entries(states)) {
    const own = port++;
    test(`${name} at ${width}x${height}`, { ...inBrowser, timeout: 120_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const review = await openReview(cleanUp, { port: own, changes });
      const { page, hasPictures, command, tool } = review;
      await page.setViewportSize({ width, height });
      await page.reload();
      await tool.getByText("You can also mark a spot").waitFor();
      await hasPictures(2);
      await reach(review);
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(out, `${width}-${name}.png`) });
      const covered = await coveredSpots(page);
      const controls = await coveredControls(page);
      const lost = drags ? JSON.stringify(await unreachableSpots(page)) : "not measured";
      tell(
        "COVER",
        `${width}x${height}`,
        name,
        "| covered of 1600:",
        JSON.stringify(covered),
        "| controls:",
        JSON.stringify(controls),
        "| out of reach:",
        lost,
      );
      assert.ok(covered.length > 0);
      if (name.startsWith("marks")) {
        const said = await command("comments");
        tell("MARK", `${width}x${height}`, JSON.stringify(said).slice(0, 1500));
        tell(
          "PINS",
          JSON.stringify(
            await tool.evaluate((host) =>
              [...(host.shadowRoot?.querySelectorAll("[class*=pin], .mark, [data-pin]") ?? [])].map(
                (one) => [one.className, JSON.stringify(one.getBoundingClientRect())],
              ),
            ),
          ),
        );
        await addKey(review).click();
        await addKey(review).waitFor({ state: "hidden" });
        const { store } = await command("comments");
        const files = readdirSync(join(store, "files"), { recursive: true, encoding: "utf8" });
        for (const file of files.filter((one) => one.endsWith(".png"))) {
          copyFileSync(
            join(store, "files", file),
            join(out, `${width}-${name}-stored-${basename(file)}`),
          );
        }
      }
    });
  }
}
