import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";

import {
  address,
  chromium,
  chromiumForAll,
  scratch,
  stepsFrom,
  withChromium,
} from "../node/fixtures/try-page.ts";
import { type Given, run } from "./record-video.ts";

const url = `${address}/moving-tone.html`;
const play = stepsFrom({ click: "#play" });
const insideSecret = { x: 400, y: 300 };
const red = [255, 0, 0];
const blue = [0, 0, 255];
const colorTolerance = 40;
const standstillMilliseconds = 1_000;

const record = (different: Partial<Given> = {}) =>
  run({
    url,
    file: join(mkdtempSync(join(scratch, "video-")), "page.mp4"),
    seconds: 3,
    size: "1920x1080",
    steps: play,
    needSound: false,
    wait: 0,
    patience: 10,
    browser: chromium,
    ...different,
  });

async function colorInFirstFrame(file: string, place: { x: number; y: number }): Promise<number[]> {
  await using cleanUp = new AsyncDisposableStack();
  const browser = await chromiumForAll.open(cleanUp);
  const page = await browser.newPage();
  cleanUp.defer(() => page.close());
  await page.route("**/page.mp4", (route) => route.fulfill({ path: file }));
  await page.goto(url);
  return await page.evaluate(async ({ x, y }) => {
    const video = document.createElement("video");
    const loaded = new Promise((resolve, reject) => {
      video.addEventListener("loadeddata", resolve);
      video.addEventListener("error", () => reject(new Error(video.error?.message)));
    });
    video.src = "page.mp4";
    await loaded;
    const pen = new OffscreenCanvas(video.videoWidth, video.videoHeight).getContext("2d");
    pen?.drawImage(video, 0, 0);
    return [...(pen?.getImageData(x, y, 1, 1).data ?? [])].slice(0, 3);
  }, place);
}

function assertColor(actual: readonly number[], expected: readonly number[]): void {
  const isNear = expected.every(
    (channel, index) => Math.abs(channel - (actual[index] ?? Number.NaN)) <= colorTolerance,
  );
  assert.ok(isNear, `${actual} is not ${expected}`);
}

describe("a page that moves and plays a tone", withChromium, () => {
  test("the saved file has its length, size, movement and sound", async (t) => {
    const { video, missed, errors, warnings } = await record({
      maxGap: standstillMilliseconds,
      needSound: true,
    });
    t.diagnostic(JSON.stringify(video));
    assert.deepEqual([missed, errors, warnings], [[], [], []]);
    assert.ok(video);
    assert.deepEqual([video.width, video.height], [1920, 1080]);
    assertColor(await colorInFirstFrame(video.file, insideSecret), red);
  });

  test("a hidden part is not in the picture, also when it fades slowly or its child insists on being visible", async () => {
    const { video, errors } = await record({ seconds: 1, hide: ["#secret"] });
    assert.deepEqual(errors, []);
    assert.ok(video);
    assertColor(await colorInFirstFrame(video.file, insideSecret), blue);
  });

  test("a page that plays nothing misses the sound that was asked for", async () => {
    const { video, missed, errors } = await record({
      seconds: 1,
      steps: stepsFrom(),
      needSound: true,
    });
    assert.deepEqual([missed, errors, video?.hasSound], [["No sound"], [], false]);
  });

  test("nothing is saved when a part to hide is not there", async () => {
    const file = join(mkdtempSync(join(scratch, "video-")), "page.mp4");
    const { video, errors } = await record({ file, hide: ["#absent"] });
    assert.equal(video, null);
    assert.match(errors.join(), /Nothing on the page matches #absent/);
    assert.deepEqual(readdirSync(dirname(file)), []);
  });
});

test("a recording that cannot be made is refused before a browser starts", async () => {
  const { openForTabCapture: _, ...cannotRecord } = chromium;
  const file = join(scratch, "refused", "page.mp4");
  for (const [different, message] of [
    [{ size: "1280x720" }, /1280x720 is too small/],
    [{ steps: stepsFrom({ picture: "menu" }) }, /The steps save a picture/],
    [{ browser: cannotRecord }, /local-chromium cannot record/],
  ] as const) {
    await assert.rejects(record({ file, ...different }), { message, exitCode: 2 });
  }
  assert.equal(existsSync(dirname(file)), false);
});
