import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import type { AgentNow } from "../core/agent-now.ts";
import { openWholeLoop } from "./fixtures/loop.ts";
import { minutesPass } from "./fixtures/pass-time.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { pressInSettings } from "./fixtures/stage.ts";
import { lastValue } from "./fixtures/value-at-last.ts";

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
    const covers = (upper: Element, lower: Element): boolean =>
      upper.closest(".editor") !== null &&
      lower.closest(".editor") === null &&
      lower.closest(".callouts") !== null;
    const keys = [...root.querySelectorAll(controls)]
      .filter(isSeen)
      .map((control) => ({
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
            !(control.contains(text) || covers(holder, control) || covers(control, holder)) &&
            boxes.some((box) => own.some((one) => isOver(one, box))),
        );
        found.push(...under.map(({ name }) => `"${text.data}" lies on "${name}"`));
      }
    }
    return found;
  });

const windows = {
  narrow: [360, 390, 500].map((width) => ({ width, height: 740 })),
  wide: [...[768, 1280].map((width) => ({ width, height: 740 })), { width: 700, height: 390 }],
};
const schemes = ["light", "dark"] as const;
type AgentState = AgentNow["is"] | "disconnected";
type Step = (person: Person) => Promise<void>;

async function openCallout(person: Person): Promise<void> {
  const isBadge = await person.look((root) => {
    const badge = root.querySelector<HTMLElement>(".callout-badge");
    return badge?.hidden === false && badge.ariaExpanded === "false";
  });
  if (isBadge) {
    await person.press("Callout A");
  }
}
type Look = readonly [string, Step, Step?];
const looksOfPanel: readonly Look[] = [
  ["small", (person) => person.press("Collapse")],
  ["large", (person) => person.press("Expand")],
  ["settings", (person) => person.press("Settings"), (person) => person.press("Settings")],
];
const themes: Look = [
  "themes",
  (person) => pressInSettings(person, "Themes"),
  (person) => person.press("Settings"),
];
async function openEditor(person: Person): Promise<void> {
  await openCallout(person);
  await person.press("Comment on callout A");
  await person.sees("Add");
}
async function closeEditor(person: Person): Promise<void> {
  await person.press("Close");
  await person.seesNoLonger("Add");
}
const looksOfEditor: readonly Look[] = (["Collapse", "Expand"] as const).map((step) => [
  `editor, ${step}`,
  async (person) => {
    await person.press(step);
    await openEditor(person);
  },
  closeEditor,
]);

const inBrowser = { skip: whyNoChromium(), timeout: 90_000 };

async function assertNothingOverlaps(
  sizes: (typeof windows)[keyof typeof windows],
  looksIn: (state: string) => readonly Look[],
): Promise<void> {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, kill } = await openWholeLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const callouts = ["h1", "#save", "#nowhere"].map((selector) => ({
    selector,
    text: "This is too small for a finger, and people miss it.",
    finding: {
      text: "Make it larger",
      evidence: [{ label: "Measurement", text: "24 px high", links: [] }],
    },
  }));
  let batch = "";
  const states: Readonly<Record<AgentState, readonly [string, () => Promise<unknown>]>> = {
    offline: ["Offline", () => ask({ word: "callouts", callouts })],
    available: [
      "Available",
      async () => {
        void ask({ word: "listen" }).then((answer) => {
          assert.ok(answer.batches, JSON.stringify(answer));
          batch = answer.batches[0].id;
        });
      },
    ],
    sent: [
      "Sent",
      async () => {
        await person.press("Whole page");
        await person.write("It is too slow");
        await page.keyboard.press("Control+Enter");
        await person.seesNoLonger("Add");
      },
    ],
    read: ["Read", () => ask({ word: "ack", batch })],
    working: [
      "Working",
      () => ask({ word: "progress", text: "Reading all the styles of this page and its parts" }),
    ],
    "not-responding": ["Not responding", () => minutesPass(page, 7)],
    disconnected: [
      "Disconnected",
      async () => {
        await kill();
        await minutesPass(page, 2);
      },
    ],
  };
  for (const [state, [words, begin]] of Object.entries(states)) {
    await begin();
    await person.sees(words);
    for (const size of sizes) {
      const found: string[] = [];
      await page.setViewportSize(size);
      for (const [look, open, close] of looksIn(state)) {
        await open(person);
        for (const colorScheme of schemes) {
          await page.emulateMedia({ colorScheme });
          const now = await lastValue(() => textsOnOtherControls(person), []);
          if (await isStateCut(person)) {
            now.push(`"${words}" is cut`);
          }
          found.push(
            ...now.map((one) => `${state}, ${size.width}, ${colorScheme}, ${look}: ${one}`),
          );
        }
        await close?.(person);
      }
      assert.deepEqual(found, []);
    }
  }
}

suite("nothing of the tool lies on another control", { concurrency: 4 }, () => {
  for (const [name, sizes] of Object.entries(windows)) {
    test(`no text does in ${name} windows, whatever the agent does`, inBrowser, () =>
      assertNothingOverlaps(sizes, (state) =>
        state === "offline" ? [...looksOfPanel, themes] : looksOfPanel,
      ),
    );
    test(
      `the open editor leaves the controls beside the callouts in view in ${name} windows`,
      inBrowser,
      () => assertNothingOverlaps(sizes, () => looksOfEditor),
    );
  }
});
