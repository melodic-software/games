import assert from "node:assert/strict";
import { test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import type { AgentNow } from "../core/agent-now.ts";
import { openWholeLoop } from "./fixtures/loop.ts";
import { minutesPass } from "./fixtures/pass-time.ts";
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
    const mayCover = [
      [".editor", ".callouts"],
      [".settings-foot", ".settings"],
    ] as const;
    const covers = (upper: Element, lower: Element): boolean =>
      mayCover.some(
        ([above, below]) => upper.closest(above) && !lower.closest(above) && lower.closest(below),
      );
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

const windows = [
  ...[360, 390, 500, 768, 1280].map((width) => ({ width, height: 740 })),
  { width: 700, height: 390 },
];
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
  ["small", (person) => person.press("Fold")],
  ["large", (person) => person.press("Unfold")],
  ["settings", (person) => person.press("Settings"), (person) => person.press("Settings")],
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
const looksOfEditor: readonly Look[] = (["Fold", "Unfold"] as const).map((step) => [
  `editor, ${step}`,
  async (person) => {
    await person.press(step);
    await openEditor(person);
  },
  closeEditor,
]);

const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 90_000,
};

async function tellFolding(person: Person): Promise<void> {
  const trace = await person.look((root) => Reflect.get(root, "trace") as string[]);
  const places = trace.flatMap((one, at) =>
    one.includes("folded") && !trace[at - 1]?.includes("click") ? [at] : [],
  );
  const around = places
    .slice(0, 2)
    .map((at) => trace.slice(Math.max(0, at - 6), at + 4).join(" | "));
  process.stderr.write(`SEEN folds without a press: ${places.length}\n`);
  process.stderr.write(`SEEN around: ${around.join(" ... ")}\n`);
}

async function assertNothingOverlaps(looks: readonly Look[]): Promise<void> {
  await using cleanUp = new AsyncDisposableStack();
  const { open, ask, kill } = await openWholeLoop(cleanUp);
  const page = await open("/page");
  const person = await personAt(page);
  const callouts = ["h1", "#save", "#nowhere"].map((selector) => ({
    selector,
    text: "This is too small for a finger, and people miss it.",
    recommendation: {
      verdict: "Make it larger",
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
    unread: [
      "Unread",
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
        await tellFolding(person);
        await kill();
        await minutesPass(page, 2);
      },
    ],
  };
  for (const [state, [words, begin]] of Object.entries(states)) {
    await begin();
    await person.sees(words);
    for (const size of windows) {
      const found: string[] = [];
      await page.setViewportSize(size);
      for (const colorScheme of schemes) {
        await page.emulateMedia({ colorScheme });
        for (const [look, open, close] of looks) {
          await open(person);
          const now = await valueAtLast(() => textsOnOtherControls(person), []);
          if (await isStateCut(person)) {
            now.push(`"${words}" is cut`);
          }
          found.push(
            ...now.map((one) => `${state}, ${size.width}, ${colorScheme}, ${look}: ${one}`),
          );
          await close?.(person);
        }
      }
      assert.deepEqual(found, []);
    }
  }
}

test("no text of the tool lies on another control, whatever the agent does", inBrowser, () =>
  assertNothingOverlaps(looksOfPanel),
);
test("the open editor leaves all controls beside the callouts in view", inBrowser, () =>
  assertNothingOverlaps(looksOfEditor),
);
