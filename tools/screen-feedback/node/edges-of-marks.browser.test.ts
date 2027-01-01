import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { CDPSession, Page } from "playwright-core";

import type { Person } from "./fixtures/person.ts";
import { seePicture } from "./fixtures/picture.ts";
import { cards, inBrowser, stageWith, useTool } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const grounds = { dark: "rgb(11, 13, 20)", light: "rgb(226, 230, 240)", red: "rgb(200, 30, 30)" };
const places = {
  Rectangle: { x: 100, y: 250 },
  Ellipse: { x: 400, y: 250 },
  Arrow: { x: 100, y: 450 },
  Pen: { x: 400, y: 450 },
};
const pixelsPerPoint = 4;
const reach = 8;
const across = [-5, -1.9, 0, 1.9, 5];

async function draw(page: Page, person: Person): Promise<void> {
  for (const [tool, { x, y }] of Object.entries(places)) {
    await useTool(page, person, tool);
    const bend = { x: x + 160, y };
    await byMouse(page, [{ x, y }, bend, { x: x + 160, y: y + 80 }], nowhere);
    await person.sees("Add");
    await person.write(tool);
    await page.keyboard.press("Enter");
    await person.seesNoLonger("Send now");
  }
}

const linesNow = (person: Person) =>
  person.look((root) =>
    [...root.querySelectorAll<SVGPathElement>(".mark .ink")].map((ink) => {
      const at = ink.getTotalLength() / 4;
      const { x, y } = ink.getPointAtLength(at);
      const next = ink.getPointAtLength(at + 1);
      const far = Math.hypot(next.x - x, next.y - y);
      const { left, top } = ink.ownerSVGElement?.getBoundingClientRect() ?? new DOMRect();
      const edge = ink.parentElement?.querySelector(".edge") ?? ink;
      return {
        x: left + x,
        y: top + y,
        aside: { x: (y - next.y) / far, y: (next.x - x) / far },
        ink: getComputedStyle(ink).stroke,
        edge: getComputedStyle(edge).stroke,
      };
    }),
  );
type Line = Awaited<ReturnType<typeof linesNow>>[number];

async function colorsAcross(page: Page, driver: CDPSession, line: Line): Promise<string[]> {
  const { x, y, aside } = line;
  const clip = {
    x: x - reach,
    y: y - reach,
    width: reach * 2,
    height: reach * 2,
    scale: pixelsPerPoint,
  };
  const { data } = await driver.send("Page.captureScreenshot", { clip });
  const browser = page.context().browser();
  assert.ok(browser);
  const { pixels, width } = await seePicture(browser, Buffer.from(data, "base64"));
  return across.map((far) => {
    const [column, row] = [aside.x, aside.y].map((to) =>
      Math.floor((reach + to * far) * pixelsPerPoint),
    );
    const at = ((row ?? 0) * width + (column ?? 0)) * 4;
    return `rgb(${pixels.subarray(at, at + 3).join(", ")})`;
  });
}

suite("edges of marks", () => {
  for (const [name, ground] of Object.entries(grounds)) {
    test(`each mark has an edge on both sides on a ${name} page`, inBrowser, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const look = `<style>:root { background: ${ground} }</style>`;
      const { page, person } = await stageWith(cleanUp, look + cards);
      const driver = await page.context().newCDPSession(page);
      await draw(page, person);
      const lines = await linesNow(person);
      const tools = Object.keys(places);
      const wanted = lines.map(({ ink, edge }, at) => {
        assert.equal(new Set([ground, edge, ink]).size, 3, "the three colors differ");
        return [tools[at], ground, edge, ink, edge, ground];
      });
      assert.equal(wanted.length, tools.length);
      const seen = () =>
        Promise.all(
          lines.map(async (line, at) => [tools[at], ...(await colorsAcross(page, driver, line))]),
        );
      await valueAtLast(seen, wanted);
    });
  }
});
