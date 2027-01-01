import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { BrowserContextOptions } from "playwright-core";

import {
  agentWith,
  dropNoise,
  expanded,
  marked,
  type Run,
  runOn,
  toThemes,
} from "./fixtures/acceptance.ts";
import { type Box, type Item, type Row, readRows } from "./fixtures/acceptance-rows.ts";
import { largePanel } from "./fixtures/loop.ts";
import { type Kind, kinds, newProfile } from "./fixtures/ordinary-browsers.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const folder = process.env.ACCEPTANCE_PICTURES ?? "/tmp/acceptance-pictures";
const examples = join(import.meta.dirname, "..", "schemas", "examples");
const wide = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };
const looks: Readonly<Record<string, BrowserContextOptions>> = {
  "1280-light": wide,
  "1280-dark": { ...wide, colorScheme: "dark" },
  "1280-whole-pixels": { ...wide, deviceScaleFactor: 1 },
  "390-light": {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  },
  "zoom-200": { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  "large-text": wide,
  forced: { ...wide, forcedColors: "active", colorScheme: "dark" },
};
type Agent = ReturnType<typeof agentWith>;
interface Walk extends Run {
  readonly agent: Agent;
  readonly isNarrow: boolean;
  part(name: string, act: () => Promise<unknown>): Promise<void>;
}

async function cropOf({ page, person }: Run, id: string, path: string): Promise<void> {
  const box = await person.look((root, given: string) => {
    const one = root.querySelector(`[data-row="${given}"]`);
    one?.scrollIntoView({ block: "nearest" });
    const { left = 0, top = 0, width = 0, height = 0 } = one?.getBoundingClientRect() ?? {};
    return { left, top, width, height };
  }, id);
  const [x, y] = [Math.max(0, box.left - 14), Math.max(0, box.top - 14)];
  const size = page.viewportSize() ?? { width: 1280, height: 800 };
  const clip = {
    x,
    y,
    width: Math.min(box.width + 28, size.width - x),
    height: Math.min(box.height + 28, size.height - y),
  };
  if (clip.width > 1 && clip.height > 1) {
    await page.screenshot({ path, clip, animations: "disabled" });
  }
}
type Ends = readonly [upper: number | null, lower: number | null];
async function findEnds({ png, places }: { png: string; places: readonly Box[] }): Promise<Ends[]> {
  const bytes = Uint8Array.from(atob(png), (one) => one.charCodeAt(0));
  const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const pen = new OffscreenCanvas(picture.width, picture.height).getContext("2d");
  pen?.drawImage(picture, 0, 0);
  const scale = picture.width / innerWidth;
  const colorAt = (x: number, y: number): number[] => [
    ...(pen?.getImageData(Math.round(x), Math.round(y), 1, 1).data ?? []),
  ];
  const endFrom = (x: number, start: number, step: 1 | -1, far: number): number | null => {
    const ground = colorAt(x, start);
    for (let gone = 1; gone < far; gone += 1) {
      const color = colorAt(x, start + gone * step);
      if (color.some((part, at) => Math.abs(part - (ground[at] ?? 0)) > 40)) {
        return (start + gone * step + (step === 1 ? 0 : 1)) / scale;
      }
    }
    return null;
  };
  return places.map(({ left, top, right, bottom }) => {
    const across = (left + right) / 2;
    const inside = 4;
    const [above, below] = [(top - 3) * scale, (bottom + 5) * scale].map(Math.round);
    return [
      endFrom(across * scale, above ?? 0, 1, (3 + inside) * scale),
      endFrom(across * scale, below ?? 0, -1, (5 + inside) * scale),
    ];
  });
}
const placesIn = (items: readonly Item[], height: number): Box[] =>
  items.flatMap(({ faces }) =>
    faces.filter(({ top, bottom }) => top > 4 && bottom < height - 7 && bottom - top < 60),
  );
const fromBox = (end: number | null, side: number | undefined): number | null =>
  end === null || side === undefined ? null : end - side;
function farApart(kind: string, all: readonly (number | null)[]): string[] {
  const found = all.filter((one) => one !== null);
  const size = Math.max(...found) - Math.min(...found);
  return found.length > 1 && size > 0.5
    ? [`${kind} ${size.toFixed(1)} (${all.map((one) => one?.toFixed(1) ?? "-").join(" | ")})`]
    : [];
}
async function withPicture({ page }: Run, rows: readonly Row[]): Promise<Row[]> {
  const height = page.viewportSize()?.height ?? 800;
  const wanted = rows.map(({ items }) => placesIn(items, height));
  const png = (await page.screenshot({ animations: "disabled" })).toString("base64");
  const ends = await page.evaluate(findEnds, { png, places: wanted.flat() });
  let first = 0;
  return rows.map((row, at) => {
    const boxes = wanted[at] ?? [];
    const own = ends.slice(first, first + boxes.length);
    first += own.length;
    const more = [
      ...farApart(
        "FACE, UPPER END",
        own.map(([upper], index) => fromBox(upper, boxes[index]?.top)),
      ),
      ...farApart(
        "FACE, LOWER END",
        own.map(([, lower], index) => fromBox(lower, boxes[index]?.bottom)),
      ),
    ];
    const kinds = more.map((words) => words.split(" (")[0]?.replaceAll(/[\d.]+/g, "#"));
    return { ...row, key: [row.key, ...kinds].join(), says: [...row.says, ...more] };
  });
}
interface Reason {
  readonly row: RegExp;
  readonly kinds: RegExp;
  readonly most: number;
  readonly why: string;
  readonly isFor?: (items: readonly Item[]) => boolean;
}
const hasTwoLines = ([title]: readonly Item[]): boolean =>
  title !== undefined && title.box.bottom - title.box.top > 2 * (title.size ?? 0);
const linesApart = (items: readonly Item[]): number => {
  const lines = items.flatMap(({ line }) => line ?? []);
  return lines.length > 1 ? Math.max(...lines) - Math.min(...lines) : Number.POSITIVE_INFINITY;
};
const reasons: readonly Reason[] = [
  {
    row: /^request > request-head;/,
    kinds: /^SEEN MIDDLE/,
    most: 99,
    why: "The step and the check stand beside the middle of both lines of the title.",
    isFor: hasTwoLines,
  },
  {
    row: /^request > request-head;/,
    kinds: /^SEEN MIDDLE/,
    most: 2.1,
    why: "The step has smaller letters and stands on the line of the title, in Firefox to the whole pixel.",
    isFor: (items) => linesApart(items) < 1.1,
  },
  {
    row: /^ul > li;/,
    kinds: /^SEEN MIDDLE/,
    most: 2.1,
    why: "The key has smaller letters than the name, and both stand on one line.",
    isFor: (items) => linesApart(items) <= 0.5,
  },
  {
    row: /./,
    kinds: /^(SEEN MIDDLE|ICON BESIDE WORDS)/,
    most: 1.2,
    why: "Chromium sets the ascent of a font in whole pixels, so words stand up to 1 px higher than an icon.",
  },
  {
    row: /settings-foot|thread-row|themes-list|> panes|> name|> layout-row/,
    kinds: /^SEEN MIDDLE/,
    most: 99,
    why: "One side has several lines, and the other stands beside all of them or beside the first.",
  },
  {
    row: /> send;|^editor > header/,
    kinds: /^(UPPER|LOWER) EDGE/,
    most: 99,
    why: "The round number is smaller than the keys and stands in their middle.",
  },
  {
    row: /writing-line/,
    kinds: /^(SEEN MIDDLE|UPPER EDGE)/,
    most: 99,
    why: "The field grows with its lines, and the keys stay at its lower end.",
  },
  {
    row: /> (tune|slide|row)\b/,
    kinds: /^(UPPER|LOWER) EDGE/,
    most: 99,
    why: "The knob of the slider is smaller than a button and stands in its middle.",
  },
  {
    row: /^(div > row|row > number-window|tune > slide|request-core > tune);/,
    kinds: /^SEEN MIDDLE/,
    most: 1.4,
    why: "The unit of a number has smaller letters and stands on the same line.",
  },
  {
    row: /^thread-row > thread;/,
    kinds: /^ICON BESIDE WORDS/,
    most: 99,
    why: "The icon belongs to the line of the status, not to the first line.",
  },
  {
    row: /themes-list|> panes/,
    kinds: /^(UPPER EDGE|LOWER EDGE|FACE)/,
    most: Number.POSITIVE_INFINITY,
    why: "Two boxes of different content, not a row of controls.",
  },
];
const looked =
  /^(LEFT EDGE|SEEN MIDDLE|ICON BESIDE WORDS|UPPER EDGE|LOWER EDGE|FACE, \w+ END) ([\d.]+)/;
const withoutReason = ({ key, says, items }: Row, textSize: number): string[] =>
  says.filter((words) => {
    const size = Number(looked.exec(words)?.[2] ?? 0) / textSize;
    return (
      size > 0.5 &&
      !reasons.some(
        ({ row, kinds, most, isFor }) =>
          row.test(key) && kinds.test(words) && size <= most && (isFor?.(items) ?? true),
      )
    );
  });
function measuring(run: Run, group: string, open: string[]): Walk["part"] {
  const textSize = group.endsWith("large-text") ? 1.6 : 1;
  const place = join(folder, group, "rows");
  mkdirSync(place, { recursive: true });
  const known = new Set<string>();
  const say = (name: string, words: string): void =>
    appendFileSync(join(folder, group, name), `${words}\n`);
  return async (name, act) => {
    await run.step(name, act);
    const measured = async (): Promise<Row[]> => withPicture(run, await run.person.look(readRows));
    const rows = await measured().catch((error: Error) => {
      say("rows.txt", `NOT MEASURED ${name}: ${error.message.slice(0, 400)}`);
      return [];
    });
    say("rows.jsonl", JSON.stringify({ part: name, rows }));
    for (const { id, key, says } of rows) {
      if (says.length > 0 && !known.has(key)) {
        known.add(key);
        const own = rows.find((row) => row.id === id && row.key === key);
        open.push(
          ...(own ? withoutReason(own, textSize) : []).map(
            (words) => `${name}: ${key.split(";")[0]}: ${words}`,
          ),
        );
        const picture = `${String(known.size).padStart(3, "0")}.png`;
        say("rows.txt", [picture, name, key, ...says].join(" ;; "));
        await cropOf(run, id, join(place, picture)).catch(() =>
          say("rows.txt", `NO PICTURE ${picture}`),
        );
      }
    }
  };
}

async function settingsOf({ part, press, page, person }: Walk): Promise<void> {
  await part("settings", () => press("Settings"));
  const groups = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>(".group-head")]
      .filter((one) => one.checkVisibility())
      .map((one) => one.textContent.trim()),
  );
  for (const group of groups) {
    await part(`settings ${group}`, () => press(group));
  }
  await part("keyboard help", async () => {
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 300);
    await page.keyboard.press("?");
  });
  await page.keyboard.press("Escape");
}
async function themesOf({ part, press, page, person, has }: Walk): Promise<void> {
  await part("themes", async () => {
    await expanded({ has, press });
    await toThemes({ has, press });
  });
  await part("more for a theme", () => press("More for Dark green"));
  await part("a theme is customized", async () => {
    await page.keyboard.press("Escape");
    await press("Customize theme");
  });
  await part("a theme gets a name", () => press("Save as"));
  await part("a theme is saved", async () => {
    await page.keyboard.press("Enter");
    await person.sees("yours");
  });
  await toList({ page, has } as Walk);
}
async function toList({ page, has }: Walk): Promise<void> {
  for (let tries = 0; tries < 5 && !(await has("Files")); tries += 1) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
}
async function pageOf({ part, press, page }: Walk): Promise<void> {
  await part("page values", () => press("Page values"));
  await part("page actions", async () => {
    await page.keyboard.press("Escape");
    await press("Page actions");
  });
  await part("a page action is refused", () => press("Play: Storm"));
  await page.keyboard.press("Escape");
}
async function commentsOf(walk: Walk): Promise<void> {
  const { part, press, write, page, person, agent, has } = walk;
  await part("composer", () => marked(walk, "#open"));
  await part("composer with words and a file", async () => {
    await write("Wider, please. It is hard to hit with gloves on.");
    await person.look(dropNoise).catch(() => undefined);
    await page.waitForTimeout(1200);
  });
  await part("details", () => press("Details"));
  await part("menu of pictures", async () => {
    await press("Details");
    if (await has("Take a screenshot")) {
      await press("Take a screenshot");
    }
  });
  await part("drafts", async () => {
    await page.keyboard.press("Escape");
    await press("Add");
    await marked(walk, "#title");
    await write("Say for which week");
    await press("Add");
    await expanded(walk);
  });
  await part("sent", async () => {
    await press("Send all");
    await person.seesNoLonger("Draft");
  });
  await part("replied", async () => {
    await agent.hears();
    await agent.replies(["c1", "question", "How wide?"], ["c2", "done", "It names the week now."]);
    await person.sees("How wide?");
  });
  await part("resolved", () => press("Resolved"));
  await part("sort menu", async () => {
    await press("All");
    await press("Sort");
  });
  await part("grouped", () => press("Group by status"));
}
async function conversationOf({ part, press, write, page, has, isNarrow }: Walk): Promise<void> {
  await page.keyboard.press("Escape");
  await part("conversation", () => press("1"));
  await part("reply", () => write("Two beds wide"));
  await part("words are changed", async () => {
    await press("Send now");
    await page.waitForTimeout(1500);
    await toList({ page, has } as Walk);
    await press("1");
    await press("Edit");
  });
  await page.keyboard.press("Escape");
  await toList({ page, has } as Walk);
  await part("files", () => press("Files"));
  await part("a file", () => press("Open "));
  await part("files again", () => press("Close the file"));
  if (isNarrow) {
    return;
  }
  await part("files in an own window", () => press("Detach Files"));
  await part("conversation in an own window", async () => {
    await expanded({ has, press });
    await press("1");
    await press("Detach Conversation");
  });
}
async function askedOf({ part, press, page, person, agent, has }: Walk): Promise<void> {
  await part("callouts", async () => {
    await page.reload();
    await page.waitForTimeout(1500);
    const evidence = [{ label: "Measurement", text: "144 px wide", links: [] }];
    await agent.ask({
      word: "callouts",
      callouts: [
        {
          selector: "#open",
          text: "This button is wider now.",
          recommendation: { verdict: "Keep it", evidence },
        },
        { selector: "#nowhere", text: "This one has no place." },
      ],
    } as never);
  });
  const request = async (name: string, words: string): Promise<void> => {
    const given = JSON.parse(
      readFileSync(join(examples, `feedback-request.${name}.example.json`), "utf8"),
    );
    await agent.ask({ word: "request", request: given } as never);
    await person.sees(words);
  };
  await part("request to approve", () => request("approve", "Is it good to merge?"));
  await part("request to approve, changes", () => press("Request changes"));
  await part("request to choose", () => request("choose", "Which layout"));
  await part("request, a value", async () => {
    await press("Board");
    if (!(await has("Keep"))) {
      await press("Next");
    }
  });
  await part("request, the check", () => press("Next"));
  await part("request to guide", () => request("guide", "Did it work?"));
  await part("request to guide, could not", () => press("Could not"));
}
async function historyOf({ part, press, page, person, has }: Walk): Promise<void> {
  await page.keyboard.press("Escape");
  await toList({ page, has } as Walk);
  await part("question before the history goes", async () => {
    await press("Settings");
    await press("Clear history");
    await person.sees("Cancel");
  });
  await press("Cancel");
  await page.keyboard.press("Escape");
  await toList({ page, has } as Walk);
}
async function placesOf({ part, press, page, person, has }: Walk): Promise<void> {
  await part("position menu", () => press("Position"));
  const places = await person.look((root) =>
    [...root.querySelectorAll<HTMLElement>("[role^=menuitem]")]
      .filter((one) => one.checkVisibility())
      .map((one) => one.textContent.replace("Here now", "").trim()),
  );
  await page.keyboard.press("Escape");
  for (const place of [...places, "Bottom right"]) {
    await part(`position ${place}`, async () => {
      await press("Position");
      await press(place);
      await expanded({ has, press });
    });
  }
}
async function walkWith(
  cleanUp: AsyncDisposableStack,
  kind: Kind,
  look: string,
): Promise<{ run: Run; open: string[] }> {
  const open: string[] = [];
  const { isMobile, ...options } = looks[look] ?? {};
  const { url, ask } = await serveWithTool(cleanUp);
  if (look === "large-text") {
    writeFileSync(
      join(String(process.env.XDG_CONFIG_HOME), "screen-feedback", "settings.json"),
      JSON.stringify({ ...largePanel, textSize: 160 }),
    );
  }
  const profile = await newProfile(kind, cleanUp, {
    ...options,
    ...(isMobile && kind !== "firefox" && { isMobile }),
  });
  const page = await profile.newPage();
  await page.goto(`${url}acceptance/house`);
  const group = `alignment-${kind}-${look}`;
  const run = await runOn(page, group, { isTouch: options.hasTouch === true });
  const walk: Walk = {
    ...run,
    agent: agentWith(ask as never),
    isNarrow: options.viewport?.width === 390,
    part: measuring(run, group, open),
  };
  await walk.part("start", () => page.waitForTimeout(1200));
  await walk.part("other shapes", () => walk.press("More shapes"));
  await walk.part("empty list", async () => {
    await page.keyboard.press("Escape");
    await expanded(walk);
  });
  await walk.part("empty files", () => walk.press("Files"));
  await walk.press("Comments");
  const places = walk.isNarrow ? [] : [placesOf];
  const ways = [
    settingsOf,
    themesOf,
    pageOf,
    commentsOf,
    historyOf,
    ...places,
    conversationOf,
    askedOf,
  ];
  for (const way of ways) {
    await way(walk).catch((error: Error) =>
      walk.note(`WAY ENDED ${way.name}: ${error.message.slice(0, 300)}`),
    );
  }
  appendFileSync(join(folder, group, "without-reason.txt"), open.join("\n"));
  return { run, open };
}
for (const kind of kinds) {
  for (const look of Object.keys(looks)) {
    test(`${kind}: rows at ${look}`, { timeout: 900_000 }, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const { run, open } = await walkWith(cleanUp, kind, look);
      assert.deepEqual(run.failed(), []);
      assert.deepEqual(open, []);
    });
  }
}
