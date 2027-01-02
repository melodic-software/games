import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Page } from "playwright-core";

import { goodTag, serveHosted, toolStands } from "./fixtures/hosted-site.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Kind, kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { serveWithTool } from "./fixtures/served-site.ts";
import { lastValue, valueAtLast } from "./fixtures/value-at-last.ts";
import { pointAt } from "./fixtures/work-on-page.ts";

const dropRedPicture = (person: Person): Promise<unknown> =>
  person.look(async (root) => {
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d");
    if (pen) {
      pen.fillStyle = "red";
      pen.fillRect(0, 0, canvas.width, canvas.height);
    }
    const content = await new Promise<Blob | null>((made) => canvas.toBlob(made));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([content ?? ""], "red.png", { type: "image/png" }));
    const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
    root.activeElement?.dispatchEvent(new DragEvent("drop", options));
  });
const isRedShown = (person: Person): Promise<boolean> =>
  person.look((root) => {
    const canvas = root.querySelector<HTMLCanvasElement>(".writing-pictures canvas");
    const [red = 0, green = 0] = canvas?.getContext("2d")?.getImageData(5, 5, 1, 1).data ?? [];
    return red > 250 && green < 5;
  });

async function isRedAfterReload(page: Page): Promise<boolean> {
  const person = await personAt(page);
  await pointAt(page, person, "#save");
  await person.write("Like this");
  await dropRedPicture(person);
  await valueAtLast(() => isRedShown(person), true);
  await person.seesNoLonger("Saving file");
  await page.reload();
  await toolStands(page);
  if (await person.look((root) => root.querySelector<HTMLElement>(".editor")?.hidden)) {
    await person.press("1");
  }
  return lastValue(() => isRedShown(person), true);
}

const places = {
  async "a dev server"(kind: Kind, cleanUp: AsyncDisposableStack): Promise<Page> {
    const { url } = await serveWithTool(cleanUp);
    const page = await (await newProfile(kind, cleanUp)).newPage();
    await page.goto(`${url}page`);
    return page;
  },
  async "a hosted page"(kind: Kind, cleanUp: AsyncDisposableStack): Promise<Page> {
    const { url } = await serveHosted(cleanUp, goodTag);
    const page = await (await newProfile(kind, cleanUp)).newPage();
    await page.goto(`${url}/page`);
    const person = await personAt(page);
    await person.press("Feedback");
    await toolStands(page);
    await person.press("Expand");
    return page;
  },
};

for (const kind of kinds) {
  suite(`a small picture in ${kind}`, () => {
    for (const [place, open] of Object.entries(places)) {
      test(`is drawn again after a reload on ${place}`, {
        skip: whyNot(kind),
        timeout: 60_000,
      }, async () => {
        await using cleanUp = new AsyncDisposableStack();
        const page = await open(kind, cleanUp);
        assert.equal(await isRedAfterReload(page), true);
      });
    }
  });
}

test("a small picture is drawn again after a reload in the window of an agent", {
  skip: whyNoChromium(),
  timeout: 30_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const page = await (await openLoop(cleanUp)).open("/page");
  assert.equal(await isRedAfterReload(page), true);
});
