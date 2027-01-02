import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { inBrowser, openPage, press } from "../../node/fixtures/open-round.ts";
import { smallRound } from "../../node/fixtures/small-round.ts";
import { openPracticeRound } from "../../node/fixtures/temporary-round.ts";

const samplesPerSecond = 8000;
function silence(seconds: number): Buffer {
  const head = Buffer.alloc(44);
  const size = seconds * samplesPerSecond;
  head.write("RIFF");
  head.writeUInt32LE(36 + size, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(samplesPerSecond, 24);
  head.writeUInt32LE(samplesPerSecond, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write("data", 36);
  head.writeUInt32LE(size, 40);
  return Buffer.concat([head, Buffer.alloc(size, 128)]);
}

test(
  "After its tooltip was seen, Play got a new icon with every moment that passed.",
  inBrowser,
  async (t) => {
    const [water, frog] = smallRound().questions;
    const shows = [{ name: "Song", file: "pictures/song.wav" }];
    const [first, ...others] = water.options;
    const round = openPracticeRound(
      smallRound({ questions: [{ ...water, options: [{ ...first, shows }, ...others] }, frog] }),
    );
    writeFileSync(join(round.folder, "pictures", "song.wav"), silence(20));
    const page = await openPage(t, await round.start());
    await press(page, "1");
    const key = page.locator(".player:visible").getByRole("button", { name: "Play" }).first();
    const tip = page.locator(".tip:visible");
    await key.hover();
    await tip.getByText("Play").waitFor();
    await page.mouse.move(1, 1);
    await tip.waitFor({ state: "detached" });
    const changes = await key.evaluate((button) => {
      const icon = button.firstElementChild;
      const sound = button.closest(".player")?.querySelector("audio");
      const iconsAfter = [1, 2, 3].map(() => {
        sound?.dispatchEvent(new Event("timeupdate"));
        return button.firstElementChild === icon;
      });
      return { hasSound: sound !== undefined && sound !== null, iconsAfter };
    });
    assert.deepEqual(changes, { hasSound: true, iconsAfter: [true, true, true] });
    await key.click();
    await page.getByRole("button", { name: "Pause" }).first().waitFor();
  },
);
