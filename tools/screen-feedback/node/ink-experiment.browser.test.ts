import assert from "node:assert/strict";
import { test } from "node:test";

import { inkOn } from "@melodic-software/browser-fixtures/ink.ts";
import { lookText } from "@melodic-software/design-system/look-text.ts";

import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";

const look = lookText({ hasFigures: false });
const ways: Record<string, string> = {
  now: "display:inline-grid;place-content:center;height:SIZE;line-height:1",
  nowtrim:
    "display:inline-grid;place-content:center;height:SIZE;line-height:1;text-box:trim-both cap alphabetic",
  align:
    "display:inline-block;align-content:center;height:SIZE;line-height:1;text-box:trim-both cap alphabetic",
  align14:
    "display:inline-block;align-content:center;height:SIZE;line-height:1.4;text-box:trim-both cap alphabetic",
  pad: "display:inline-block;padding-block:calc((SIZE - 1cap)/2);line-height:1;text-box:trim-both cap alphabetic",
  button: "display:inline-block;height:SIZE;line-height:1;text-box:trim-both cap alphabetic",
  flex: "display:inline-flex;align-items:center;justify-content:center;height:SIZE;line-height:1",
  flexround:
    "display:inline-flex;align-items:center;justify-content:center;height:round(SIZE,2px);line-height:1",
};
const sizes = [12, 12.25, 13.125, 14, 15, 16.5, 18];
for (const kind of kinds) {
  test(`ways in ${kind}`, { skip: whyNot(kind), timeout: 110_000 }, async () => {
    const offMiddle: string[] = [];
    for (const scale of [1, 1.25, 1.5, 2]) {
      await using cleanUp = new AsyncDisposableStack();
      const context = await newProfile(kind, cleanUp, {
        viewport: { width: 1000, height: 700 },
        deviceScaleFactor: scale,
      });
      const page = await context.newPage();
      const rows = Object.entries(ways).map(([name, style]) => {
        const cells = sizes.map((size) => {
          const rule = `font-size:${size}px;${style.replaceAll("SIZE", "1.6667em")}`;
          const inside = name.startsWith("flex")
            ? '<span style="text-box:trim-both cap alphabetic">H</span>'
            : "H";
          const tag = name === "button" ? "button" : "kbd";
          return `<${tag} class="${name}-${size}" style="${rule};padding-inline:6px;background:#ddd;border:0;font-weight:700;font-family:Screen Words;color:#000;margin:0 7px;vertical-align:top">${inside}</${tag}>`;
        });
        return `<p style="margin:0 0 9.3px">${cells.join("")}</p>`;
      });
      await page.setContent(`<style>${look}</style>${rows.join("")}`);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const all = await inkOn(page);
      offMiddle.push(
        ...all
          .filter(({ name, down }) => name.includes(" flex-") && Math.abs(down) > 0.5)
          .map(({ name, down }) => `${scale} ${name} ${down}`),
      );
      assert.equal(all.length, 56);
      for (const name of Object.keys(ways)) {
        const own = all.filter((one) => one.name.includes(` ${name}-`));
        process.stdout.write(
          `INK ${kind} ${scale} ${name}: ${own.map(({ down, across }) => `${down}/${across}`).join(" ")}\n`,
        );
      }
      if (scale === 1) {
        const can = await page.evaluate(() => [
          navigator.userAgent,
          CSS.supports("text-box", "trim-both cap alphabetic"),
        ]);
        process.stdout.write(`INK ${kind} ${can.join(" ")}\n`);
      }
    }
    assert.deepEqual(offMiddle, []);
  });
}
