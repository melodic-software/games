import assert from "node:assert/strict";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import type { AgentNow } from "../core/agent-now.ts";
import { openWholeLoop } from "./fixtures/loop.ts";
import { minutesPass } from "./fixtures/minutes-pass.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const isStateCut = (person: Person): Promise<boolean> =>
  person.look((root) => {
    const state = root.querySelector(".presence-says > :first-child");
    return !state || state.scrollWidth > state.clientWidth;
  });
const textsOnOtherControls = (person: Person): Promise<string[]> =>
  person.look((root) => {
    const controls = "button, a, summary, input, select, textarea, [tabindex]";
    const slack = 1;
    const isSeen = (one: Element): boolean =>
      one.checkVisibility({ visibilityProperty: true }) && !one.closest(".unseen");
    function partsSeen(boxes: Iterable<DOMRect>, around: Element | null): DOMRect[] {
      let parts = [...boxes];
      for (let at = around; at; at = at.parentElement) {
        if (getComputedStyle(at).overflow !== "visible") {
          const { left, top, right, bottom } = at.getBoundingClientRect();
          parts = parts.map((one) => {
            const [x, y] = [Math.max(one.left, left), Math.max(one.top, top)];
            const [end, foot] = [Math.min(one.right, right), Math.min(one.bottom, bottom)];
            return new DOMRect(x, y, Math.max(0, end - x), Math.max(0, foot - y));
          });
        }
      }
      return parts.filter(({ width, height }) => width > slack && height > slack);
    }
    const isOver = (one: DOMRect, other: DOMRect): boolean =>
      Math.min(one.right, other.right) - Math.max(one.left, other.left) > slack &&
      Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > slack;
    const keys = [...root.querySelectorAll(controls)].filter(isSeen).map((control) => ({
      control,
      name: control.ariaLabel ?? control.textContent,
      boxes: partsSeen(control.getClientRects(), control.parentElement),
    }));
    const reader = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    while (reader.nextNode()) {
      const text = reader.currentNode as Text;
      const { parentElement: holder } = text;
      if (holder && isSeen(holder) && text.data.trim() !== "") {
        const words = new Range();
        words.selectNodeContents(text);
        const own = partsSeen(words.getClientRects(), holder);
        const under = keys.filter(
          ({ control, boxes }) =>
            !control.contains(text) && boxes.some((box) => own.some((one) => isOver(one, box))),
        );
        found.push(...under.map(({ name }) => `"${text.data}" lies on "${name}"`));
      }
    }
    return found;
  });

const widths = [360, 390, 500, 768, 1280];
const schemes = ["light", "dark"] as const;
type AgentState = AgentNow["is"] | "lost";

test("no text of the tool lies on another control, whatever the agent does", {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 90_000,
}, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, kill } = await openWholeLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const callouts = ["h1", "#save", "#nowhere"].map((selector) => ({
    selector,
    words: "This is too small for a finger, and people miss it.",
    recommendation: {
      verdict: "Make it larger",
      evidence: [{ label: "Measurement", words: "24 px high", links: [] }],
    },
  }));
  let batch = "";
  const states: Readonly<Record<AgentState, readonly [string, () => Promise<unknown>]>> = {
    away: ["No agent is listening", () => ask({ word: "explain", callouts })],
    listens: [
      "Agent is listening",
      async () => {
        void ask({ word: "listen" }).then(({ batches }) => {
          batch = batches[0].id;
        });
      },
    ],
    unread: [
      "Not read yet",
      async () => {
        await person.press("Say what you want");
        await person.write("It is too slow");
        await page.keyboard.press("Control+Enter");
      },
    ],
    read: ["Agent has read it", () => ask({ word: "ack", batch })],
    works: [
      "Agent is working",
      () => ask({ word: "working", words: "Reading all the styles of this page and its parts" }),
    ],
    silent: ["Agent is silent", () => minutesPass(page, 7)],
    lost: [
      "Not connected",
      async () => {
        await kill();
        await minutesPass(page, 2);
      },
    ],
  };
  const found: string[] = [];
  for (const [state, [words, begin]] of Object.entries(states)) {
    await begin();
    await person.sees(words);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 740 });
      for (const colorScheme of schemes) {
        await page.emulateMedia({ colorScheme });
        for (const [step, look] of [
          ["Fold", "small"],
          ["Unfold", "large"],
        ] as const) {
          await person.press(step);
          const now = await valueAtLast(() => textsOnOtherControls(person), []);
          if (await isStateCut(person)) {
            now.push(`"${words}" is cut`);
          }
          found.push(...now.map((one) => `${state}, ${width}, ${colorScheme}, ${look}: ${one}`));
        }
      }
    }
  }
  assert.deepEqual(found, []);
});
