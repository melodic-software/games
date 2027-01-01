// biome-ignore-all lint/performance/useDomNodeTextContent: a person does not read what is hidden
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { BrowserContextOptions, Page } from "playwright-core";

import { faultsSeen } from "./acceptance-seen.ts";
import { faultsIn } from "./faults.ts";
import { type Loop, openLoop } from "./loop.ts";
import { pages } from "./pages.ts";
import { type Person, personAt } from "./person.ts";
import type { Point } from "./places.ts";

const folder = process.env.ACCEPTANCE_PICTURES ?? "/tmp/acceptance-pictures";
const patience = 6000;
const settling = 450;

const style = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>
:root { color-scheme: light dark; --ground: #f4f7f2; --card: #fff; --ink: #1d2a20; --quiet: #5b6b5f; --line: #d5dfd4; --main: #2c7a4b; }
@media (prefers-color-scheme: dark) { :root { --ground: #131a15; --card: #1d2720; --ink: #e6efe7; --quiet: #9db0a1; --line: #34433a; --main: #5cc389; } }
* { box-sizing: border-box } body { margin: 0; background: var(--ground); color: var(--ink); font: 16px/1.5 Georgia, serif }
header { display: flex; flex-wrap: wrap; gap: 20px; align-items: center; padding: 14px 24px; background: var(--card); border-bottom: 1px solid var(--line) }
header a { color: var(--quiet) } header b { font-size: 20px }
main { max-width: 1000px; margin: 24px auto; padding: 0 16px } section { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 18px; margin-bottom: 18px }
button { font: inherit; border: 0; border-radius: 6px; padding: 9px 16px; background: var(--main); color: var(--ground); cursor: pointer }
input { font: inherit; padding: 8px; border: 1px solid var(--quiet); border-radius: 6px; max-width: 100%; background: transparent; color: inherit }
table { border-collapse: collapse; width: 100% } td, th { text-align: left; padding: 9px 6px; border-top: 1px solid var(--line) }
</style>`;
const beds = ["Fern", "Basil", "Lavender", "Sage", "Mint", "Thyme", "Clover", "Ivy"].map(
  (name, at) =>
    `<tr id="bed-${at + 1}"><td>${name}</td><td>Bed ${at + 1}</td><td>${(at * 7) % 5} days</td></tr>`,
);
const plants = `<!doctype html><html lang="en"><title>Greenhouse</title>${style}
<header><b>Greenhouse</b><a href="#beds">Beds</a><a href="#tools">Tools</a><button id="help">Help</button></header>
<main><section id="top"><h1 id="title">Watering plan</h1><p id="about">Eight beds, two of them are dry.</p><button id="new">New bed</button></section>
<section id="beds"><label>Find a bed <input id="find" placeholder="Name"></label><table><tr><th>Plant</th><th>Place</th><th>Last water</th></tr>${beds.join("")}</table></section>
<section id="tools"><h2>Tools</h2><p>Two cans and one hose.</p><button id="lend">Lend</button></section>
<section id="end" style="height: 900px"><h2>Notes</h2><p id="last">Nothing was written today.</p></section></main>
<script>document.querySelector("#help").onclick = () => { document.querySelector("#about").textContent = "Help was pressed."; };</script>`;

const views = `<!doctype html><html lang="en"><title>Greenhouse views</title>${style}
<header><b>Greenhouse</b><a id="go-beds" href="/acceptance/views">Beds</a><a id="go-tools" href="/acceptance/views/tools">Tools</a></header><main></main>
<script>
const show = () => { const isTools = location.pathname.endsWith("tools");
  document.title = isTools ? "Tools" : "Beds";
  document.querySelector("main").innerHTML = isTools ? '<section><h1 id="title">Tools</h1><p id="hose">One hose</p></section>' : '<section><h1 id="title">Beds</h1><p id="fern">Fern</p></section>'; };
addEventListener("click", (event) => { const link = event.target.closest("a"); if (link) { event.preventDefault(); history.pushState({}, "", link.href); show(); } });
addEventListener("popstate", show); show();
</script>`;

const framed = `<!doctype html><html lang="en"><title>Framed greenhouse</title>${style}
<header><b>Two drafts</b></header><main style="max-width: none"><section><h1 id="title">Draft A</h1><iframe id="draft" src="/acceptance/plants" style="width: 100%; max-width: 720px; height: 460px; border: 1px solid"></iframe></section></main>`;

const canvas = `<!doctype html><html lang="en"><title>Pond</title><style>body { margin: 0; overflow: hidden; background: #0d2a33 } canvas { display: block }</style><canvas id="pond"></canvas>
<script>
globalThis.heard = []; for (const type of ["keydown", "keyup", "pointerdown", "pointerup", "click", "wheel"]) addEventListener(type, (event) => heard.push(type + " " + (event.key ?? "")));
const canvas = document.querySelector("canvas"), pen = canvas.getContext("2d"); let at = 0;
function draw() { canvas.width = innerWidth; canvas.height = innerHeight; at += 1.5;
  pen.fillStyle = "#123c48"; pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = "#e6c35c"; pen.beginPath(); pen.arc(120 + (at % Math.max(200, canvas.width - 240)), canvas.height / 3, 42, 0, 7); pen.fill();
  pen.fillStyle = "#4f9c6e"; pen.fillRect(0, canvas.height - 90, canvas.width, 90); pen.fillStyle = "#fff"; pen.font = "20px sans-serif"; pen.fillText("Fish: 3", 20, 34); requestAnimationFrame(draw); }
draw();
</script>`;

const house = `<!doctype html><html lang="en"><title>Glass house</title><meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root { color-scheme: light dark } body { font: 16px/1.5 Georgia, serif; margin: 24px } button { font: inherit; padding: 9px 16px }</style>
<h1 id="title">Glass house</h1><p id="air"></p><button id="open">Open the roof</button><p id="end" style="margin-top: 700px">Nothing else.</p>
<script>
const number = (label, start, max, unit = "") => ({ kind: "number", label, group: "Air", min: 0, max, step: 1, start, now: start, unit });
const values = {
  warmth: { ...number("Warmth", 21, 40, "degrees"), help: "How warm the air is.", less: "cold", more: "hot" },
  damp: number("Damp", 60, 100, "percent"),
  lamp: { kind: "switch", label: "Lamp", group: "Light", start: false, now: false },
  blind: { kind: "choice", label: "Blind", group: "Light", options: ["up", "half", "down"], start: "up", now: "up" },
  soil: { kind: "choice", label: "Soil for the plants in the long bed by the door", group: "Ground", options: ["sand", "peat-free compost with bark", "clay and gravel mixed"], start: "sand", now: "sand" },
  glass: { kind: "color", label: "Glass", group: "Light", start: "#cfe8dd", now: "#cfe8dd" },
};
for (let at = 1; at <= 9; at += 1) values["fan" + at] = { ...number("Fan " + at, at, 10), group: "Fans" };
const listeners = new Set(); let visits = 0;
const show = () => { document.querySelector("#air").textContent = "Warmth " + values.warmth.now + ", lamp " + (values.lamp.now ? "on" : "off") + ", blind " + values.blind.now + ", visits " + visits; document.body.style.background = values.glass.now === "#cfe8dd" ? "" : values.glass.now; for (const one of listeners) one(); };
const entry = (id, title, description, actions) => ({ id, title, description, actions });
const load = { id: "load", title: "Load" };
globalThis.screenFeedback = {
  state: {
    read: () => ({ description: "Warmth " + values.warmth.now + ", visits " + visits, now: { warmth: values.warmth.now, visits } }),
    restore: (now) => { if (globalThis.isBroken) throw new Error("This moment belongs to an older glass house."); values.warmth.now = now.warmth; visits = now.visits; show(); },
  },
  values: { read: () => ({ format: "values", version: 1, subject: "glass-house", values }), set: (id, to) => { values[id].now = to; show(); } },
  lists: {
    read: () => [
      { id: "moments", title: "Saved moments", entries: [
        entry("dawn", "Dawn", "Cold, the lamp is on", [load, { id: "delete", title: "Delete", disabledReason: "Dawn is always there." }]),
        entry("noon", "Noon on the hottest day of the year, with all windows open", "Warmth 38", [load, { id: "delete", title: "Delete" }]),
        entry("storm", "Storm", undefined, [{ id: "break", title: "Play" }]) ] },
      { id: "helpers", title: "Helpers", entries: Array.from({ length: 12 }, (_, at) => entry("h" + at, "Helper " + (at + 1), undefined, [load])) },
      { id: "none", title: "Empty list", entries: [] },
    ],
    act: async (list, id, action) => { if (action === "break") throw new Error("The storm is not recorded yet."); await new Promise((done) => setTimeout(done, 700)); visits += 1; values.warmth.now = id === "noon" ? 38 : 9; show(); },
  },
  subscribe: (changed) => { listeners.add(changed); return () => listeners.delete(changed); },
};
show();
</script>`;

Object.assign(pages as Record<string, string>, {
  "/acceptance/house": house,
  "/acceptance/plants": plants,
  "/acceptance/width-first": plants
    .replace(/<meta[^>]*>/, "")
    .replace(
      "<title>",
      '<meta name="viewport" content="width=device-width, initial-scale=1"><title>',
    ),
  "/acceptance/views": views,
  "/acceptance/views/tools": views,
  "/acceptance/framed": framed,
  "/acceptance/canvas": canvas,
});

interface Help {
  readonly nameOf: (one: Element) => string;
  readonly seen: readonly HTMLElement[];
  readonly windows: readonly HTMLElement[];
  readonly controls: readonly HTMLElement[];
  readonly windowOf: (one: Element) => Element | undefined;
  readonly scrolls: (one: Element) => { readonly x: boolean; readonly y: boolean };
}
function helpIn(root: ShadowRoot): Help {
  const isSeen = (one: Element): boolean => {
    const { width, height } = one.getBoundingClientRect();
    return (
      Math.min(width, height) >= 1 &&
      one.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  };
  const seen = [...root.querySelectorAll<HTMLElement>("*")].filter(isSeen);
  const windows = seen.filter((one) =>
    one.matches(
      ".desk, .own-window, .editor, [role=dialog], [role=menu], .callout, .launcher button",
    ),
  );
  const around = (one: Element): Element[] => {
    const all: Element[] = [];
    for (let at = one.parentElement; at; at = at.parentElement) {
      all.push(at);
    }
    return all;
  };
  const isClipped = (one: Element): boolean => {
    const own = one.getBoundingClientRect();
    const [x, y] = [own.left + own.width / 2, own.top + own.height / 2];
    return around(one)
      .filter((at) => getComputedStyle(at).overflow !== "visible")
      .map((at) => at.getBoundingClientRect())
      .some(({ left, top, right, bottom }) => x < left || x > right || y < top || y > bottom);
  };
  const controls = seen
    .filter((one) =>
      one.matches(
        "button, a[href], input, textarea, select, summary, [role=radio], [role=slider], [role=switch], [role=tab]",
      ),
    )
    .filter((one) => !isClipped(one));
  return {
    seen,
    windows,
    controls,
    nameOf: (one) =>
      (
        one.getAttribute("aria-label") ||
        one.textContent ||
        one.getAttribute("class") ||
        one.localName
      )
        .trim()
        .replaceAll(/\s+/g, " ")
        .slice(0, 45),
    windowOf: (one) => windows.findLast((other) => other !== one && other.contains(one)),
    scrolls(one) {
      const { overflowX, overflowY } = getComputedStyle(one);
      const isBar = (kind: string): boolean => kind === "auto" || kind === "scroll";
      return {
        x: isBar(overflowX) && one.scrollWidth > one.clientWidth + 1,
        y: isBar(overflowY) && one.scrollHeight > one.clientHeight + 1,
      };
    },
  };
}
const findOffScreen = (_: ShadowRoot, { windows, nameOf }: Help): string[] =>
  windows.flatMap((one) => {
    const { left, top, right, bottom } = one.getBoundingClientRect();
    const isOut = Math.min(left, top, innerWidth - right, innerHeight - bottom) < -1;
    return isOut
      ? [
          `OFF SCREEN ${nameOf(one)} ${[left, top, right, bottom].map(Math.round).join()} of ${innerWidth}x${innerHeight}`,
        ]
      : [];
  });
const findSmall = (root: ShadowRoot, { controls, nameOf }: Help): string[] =>
  controls.flatMap((one) => {
    const { left, top, width, height } = one.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    const isSmall =
      Math.min(width, height) < 23.5 && !one.matches("a, [type=range], [role=slider]");
    const around = [
      [-11.5, 0],
      [11.5, 0],
      [0, -11.5],
      [0, 11.5],
    ] as const;
    const reacts = (): boolean =>
      around.every(([a, b]) => one.contains(root.elementFromPoint(x + a, y + b)));
    return isSmall && !reacts()
      ? [`SMALL ${Math.round(width)}x${Math.round(height)}: ${nameOf(one)}`]
      : [];
  });
const findCovered = (root: ShadowRoot, { controls, nameOf, windowOf }: Help): string[] =>
  controls.flatMap((one) => {
    const { left, top, width, height } = one.getBoundingClientRect();
    const at = root.elementFromPoint(left + width / 2, top + height / 2);
    const isOwn = !at || one.contains(at) || at.contains(one) || one.closest("label")?.contains(at);
    return !isOwn && windowOf(at) === windowOf(one)
      ? [`COVERED ${nameOf(one)} by ${nameOf(at)}`]
      : [];
  });
const findOverlap = (_: ShadowRoot, { controls, nameOf, windowOf }: Help): string[] =>
  controls.flatMap((one, at) =>
    controls
      .slice(at + 1)
      .filter(
        (other) =>
          !one.contains(other) && !other.contains(one) && windowOf(one) === windowOf(other),
      )
      .flatMap((other) => {
        const [a, b] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
        const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return Math.min(width, height) > 2
          ? [`OVERLAP ${nameOf(one)} / ${nameOf(other)} ${Math.round(width)}x${Math.round(height)}`]
          : [];
      }),
  );
const findCut = (_: ShadowRoot, { seen, nameOf }: Help): string[] =>
  seen
    .filter((one) => one.clientWidth > 3 && !one.closest(".unseen"))
    .filter((one) =>
      [...one.childNodes].some((node) => node instanceof Text && node.data.trim() !== ""),
    )
    .flatMap((one) => {
      const { overflow, textOverflow, webkitLineClamp } = getComputedStyle(one);
      const isWider = one.scrollWidth > one.clientWidth + 2;
      const isHigher = one.scrollHeight > one.clientHeight + 3;
      if (overflow === "visible") {
        return isWider ? [`RUNS OVER ${nameOf(one)}`] : [];
      }
      const isTold = webkitLineClamp !== "none" || textOverflow === "ellipsis";
      const isHiding = /hidden|clip/.test(overflow) && (isWider || isHigher);
      return isHiding ? [`${isTold ? "SHORTENED" : "CUT"} ${nameOf(one)}`] : [];
    });
const findScrolls = (_: ShadowRoot, { seen, scrolls, nameOf }: Help): string[] =>
  seen
    .filter((one) => !one.matches("textarea, input"))
    .flatMap((one) => {
      const { x, y } = scrolls(one);
      const isInside =
        y && seen.some((other) => other !== one && other.contains(one) && scrolls(other).y);
      return [
        ...(x ? [`SCROLLS SIDEWAYS ${nameOf(one)}`] : []),
        ...(isInside ? [`SCROLL IN SCROLL ${nameOf(one)}`] : []),
      ];
    });
const finders = [findOffScreen, findSmall, findCovered, findOverlap, findCut, findScrolls];
const layoutFaults = `(root) => { const help = (${helpIn.toString()})(root); return [${finders.join(", ")}].flatMap((find) => find(root, help)); }`;

type Ask = Loop["ask"];
export interface Run {
  readonly page: Page;
  readonly person: Person;
  note(words: string): void;
  shot(name: string): Promise<void>;
  failed(): readonly string[];
  step(name: string, act: () => Promise<unknown>): Promise<void>;
  press(name: string): Promise<void>;
  has(name: string): Promise<boolean>;
  hit(at: Point): Promise<void>;
  on(selector: string, across?: number): Promise<Point>;
  draw(tool: string, from: Point, to: Point): Promise<void>;
  write(words: string, pause?: number): Promise<void>;
  rows(when: string): Promise<void>;
}
const wordsReplacedInRound3: readonly (readonly [row: number, words: RegExp])[] = [
  [1, /^New$|\bNew repl(y|ies)\b|\b(as|not) seen\b/],
  [2, /(Comments|What you sent): Unread/],
  [3, /^Not sent(: .*)?$|Nothing waits to be sent/],
  [4, /\bFinished\b/],
  [5, /\b[Cc]onnecting again\b/],
  [6, /Waiting to go out|[Nn]ot arrived yet/],
  [8, /^Reword|[Dd]rop the suggestion/],
  [9, /Save a copy/],
  [11, /Order of the agent|^Waits$/],
  [12, /\b[Nn]ot kept\b|No comment fits/],
  [13, /^Answers$/],
  [14, /^Which (comments|files)|Take this message away/],
  [15, /\b([Uu]nf|[Ff])old(ed|s)?\b/],
  [16, /\b[Ll]oose\b/],
  [17, /window of its own/],
  [18, /\b[Zz]ones?\b|Share of the side/],
  [19, /^(Last )?[Pp]lace$|first place, size/],
  [20, /Reset the layout/],
  [21, /Other shapes/],
  [22, /\b[Ff]ilms?\b/],
  [23, /Shortcut letters/],
  [24, /(?<![$-]|[Aa]rrow |these )\b[Kk]eys?\b/],
  [25, /\b([Vv]alues|[Ll]ists) of the page\b/],
  [26, /less motion/],
  [27, /\b([Ee]dit|[Tt]his|[Aa]|[Tt]he) look\b/],
  [28, /Forget mine/],
  [29, /Give to the repository/],
  [30, /\b[Rr]eady-made\b/],
  [31, /\b[Mm]ain color\b/],
  [32, /^Corners( of panels| from)?$|\bcorners are\b/],
  [33, /^Slots$/],
  [34, /Smallest target/],
  [35, /^Good$/],
  [38, /\b(browsersFor|startWindowFor|joinWindowOf)Person\b/],
  [39, /\bhidden browser\b/],
  [42, /screenFeedbackForVite/],
  [43, /\bweb sockets?\b/],
  [46, /refusedBecause/],
  [48, /\bunsent(Count|Since)?\b/],
  [54, /\bkey(Height|Depth)\b/],
];
export const replacedIn = (text: string): string[] =>
  wordsReplacedInRound3.flatMap(([row, words]) =>
    words.test(text) ? [`REPLACED WORD, row ${row}: ${text.slice(0, 120)}`] : [],
  );
const textsIn = (root: ShadowRoot): string[] => {
  const all = [...root.querySelectorAll("*:not(style, script)")].flatMap((one) => [
    ...[...one.childNodes].map((node) => (node instanceof Text ? node.data : "")),
    ...["aria-label", "aria-description", "aria-valuetext", "title", "placeholder"].map(
      (name) => one.getAttribute(name) ?? "",
    ),
  ]);
  return [...new Set(all.map((text) => text.trim()).filter((text) => text !== ""))];
};

const slug = (words: string): string =>
  words
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .slice(0, 50);

export async function runOn(
  page: Page,
  group: string,
  { isTouch = false, looks = true } = {},
): Promise<Run> {
  const place = join(folder, group);
  mkdirSync(place, { recursive: true });
  const person = await personAt(page);
  let count = 0;
  const failures: string[] = [];
  const known = new Set<string>();
  const note = (words: string): void => appendFileSync(join(place, "notes.txt"), `${words}\n`);
  page.on("pageerror", ({ message }) => note(`PAGE ERROR after ${count}: ${message}`));
  page.on("console", (said) => {
    if (["error", "warning"].includes(said.type())) {
      note(`CONSOLE ${said.type()} after ${count}: ${said.text().slice(0, 300)}`);
    }
  });
  page.on("dialog", async (dialog) => {
    note(`ASKED after ${count}: ${dialog.type()} ${dialog.message()}`);
    await dialog.accept();
  });
  const lookWith = <Result>(source: string): Promise<Result> =>
    person.look({ toString: () => source } as unknown as (root: ShadowRoot) => Result);
  const keyAt = (name: string): Promise<Point | undefined> =>
    lookWith(`async (root) => {
      const wanted = ${JSON.stringify(name)};
      const namesOf = (one) => [one.ariaLabel, one.innerText?.trim().split("\\n")[0], one.innerText?.trim(), one.getAttribute("placeholder")].filter(Boolean);
      const keys = [...root.querySelectorAll("button, textarea, input, [role=menuitem], [role=menuitemradio], [role=radio], summary, a, label")].filter((one) => one.checkVisibility({ visibilityProperty: true }) && !one.disabled);
      const key = keys.find((one) => namesOf(one).includes(wanted)) ?? keys.find((one) => namesOf(one).some((says) => says.startsWith(wanted)));
      if (!key) return undefined;
      const middle = () => { const { x, y, width, height } = key.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; };
      const first = middle();
      if (!key.contains(root.elementFromPoint(first.x, first.y))) key.scrollIntoView({ block: "center" });
      for (let last = middle(), tries = 0; tries < 90; tries += 1) {
        await new Promise((seen) => requestAnimationFrame(seen));
        const now = middle();
        if (now.x === last.x && now.y === last.y && tries > 3) break;
        last = now;
      }
      return middle();
    }`);
  const hit = async ({ x, y }: Point): Promise<void> =>
    isTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  async function press(name: string): Promise<void> {
    for (const end = Date.now() + patience; ; await sleep(100)) {
      const at = await keyAt(name);
      if (at) {
        await hit(at);
        return;
      }
      if (Date.now() > end) {
        throw new Error(`There is no key "${name}".`);
      }
    }
  }
  function noteOnce(kind: string, words: string): void {
    if (!known.has(kind)) {
      known.add(kind);
      note(words);
    }
  }
  async function noteReplacedWords(name: string): Promise<void> {
    const texts = await person.look(textsIn).catch((): string[] => []);
    for (const found of texts.flatMap(replacedIn)) {
      noteOnce(found, `${count} ${name}: ${found}`);
    }
  }
  async function shot(name: string): Promise<void> {
    count += 1;
    await sleep(settling);
    await noteReplacedWords(name);
    await page.screenshot({
      path: join(place, `${String(count).padStart(2, "0")}-${slug(name)}.png`),
      caret: "initial",
    });
    if (!looks) {
      return;
    }
    const seen = await faultsSeen(page, person).catch((error: Error) => [
      `NOT MEASURED ${error.message.slice(0, 200)}`,
    ]);
    for (const fault of seen) {
      noteOnce(fault.replaceAll(/[\d.]+/g, "#"), `${count} ${name}: ${fault}`);
    }
    for (const find of [layoutFaults, faultsIn.toString()]) {
      const faults = await lookWith<string[]>(find).catch((error: Error) => [
        `CHECK FAILED ${error.message.slice(0, 200)}`,
      ]);
      for (const fault of faults) {
        noteOnce(fault.replaceAll(/\d+/g, "#"), `${count} ${name}: ${fault}`);
      }
    }
  }
  const run: Run = {
    page,
    person,
    note,
    shot,
    failed: () => failures,
    press,
    hit,
    has: async (name) => (await keyAt(name)) !== undefined,
    async step(name, act) {
      let isGood = true;
      try {
        await act();
      } catch (error) {
        isGood = false;
        failures.push(name);
        note(
          `FAILED ${count + 1} ${name}: ${(error as Error).message.slice(0, 900).replaceAll("\n", " / ")}`,
        );
      }
      await shot(isGood ? name : `failed ${name}`).catch((error: Error) =>
        note(`NO PICTURE ${name}: ${error.message.slice(0, 300)}`),
      );
    },
    async on(selector, across = 0.5) {
      const isInView = await page
        .locator(selector)
        .first()
        .evaluate((one) => {
          const { top, bottom } = one.getBoundingClientRect();
          return top > 20 && bottom < innerHeight;
        });
      if (!isInView) {
        await page.evaluate(() => scrollTo(0, 0));
        await sleep(300);
      }
      const box = await page.locator(selector).first().boundingBox();
      if (!box) {
        throw new Error(`${selector} is not on the page.`);
      }
      return { x: box.x + box.width * across, y: box.y + box.height / 2 };
    },
    async draw(tool, from, to) {
      if (!(await run.has(tool))) {
        await press("More shapes");
      }
      await press(tool);
      await person.mayMark();
      if (isTouch && page.context().browser()?.browserType().name() === "chromium") {
        const driver = await page.context().newCDPSession(page);
        const points = [0, 0.3, 0.6, 1].map((part) => ({
          x: from.x + (to.x - from.x) * part,
          y: from.y + (to.y - from.y) * part,
        }));
        for (const [at, point] of points.entries()) {
          await driver.send("Input.dispatchTouchEvent", {
            type: at === 0 ? "touchStart" : "touchMove",
            touchPoints: [point],
          });
        }
        await driver.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2 + 12, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();
      }
      await person.sees("Add");
    },
    async write(words, pause = 0) {
      await page.keyboard.type(words, { delay: pause });
    },
    async rows(when) {
      const rows = await person.look((root) =>
        [...root.querySelectorAll<HTMLElement>(".threads > li")].map((one) =>
          one.textContent.replaceAll("\n", " | "),
        ),
      );
      note(`List ${when}: ${JSON.stringify(rows).slice(0, 1200)}`);
    },
  };
  return run;
}

export interface Driven extends Run {
  readonly ask: Ask;
  readonly loop: Loop;
  hears(): Promise<readonly { readonly id: string }[]>;
  replies(...replies: readonly (readonly [string, string, string?])[]): Promise<void>;
}
export async function drivenAt(
  cleanUp: AsyncDisposableStack,
  group: string,
  path: string,
  options: BrowserContextOptions = {},
): Promise<Driven> {
  const loop = await openLoop(cleanUp);
  await loop.browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await loop.open(path);
  const run = await runOn(page, group, { isTouch: options.hasTouch === true });
  return Object.assign(run, { loop }, agentWith(loop.ask));
}
export const agentWith = (ask: (request: never) => Promise<unknown>) => ({
  ask: ask as Ask,
  async hears() {
    const { batches = [] } = (await ask({ word: "listen", seconds: 5 } as never)) as {
      batches?: { id: string }[];
    };
    for (const { id } of batches) {
      await ask({ word: "ack", batch: id } as never);
    }
    return batches;
  },
  async replies(...replies: readonly (readonly [string, string, string?])[]) {
    await ask({
      word: "reply",
      replies: replies.map(([comment, status, text]) => ({
        comment,
        status,
        ...(text && { text }),
      })),
    } as never);
  },
});

export const marked = async (
  { page, press, person, hit, on }: Run,
  selector: string,
): Promise<void> => {
  await press("Point");
  await person.mayMark();
  await hit(await on(selector));
  await person.sees("Add");
  for (const end = Date.now() + 5000; Date.now() < end; await page.waitForTimeout(20)) {
    const isReady = await person.look((root) => {
      const field = root.activeElement;
      return (
        field instanceof HTMLTextAreaElement && !field.closest(".unseen") && field.value === ""
      );
    });
    if (isReady) {
      return;
    }
  }
  throw new Error("The empty field has no focus.");
};
export const asksToStay = ({ page }: Run): Promise<boolean> =>
  page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));

export const looks: Readonly<Record<string, BrowserContextOptions>> = {
  "1280-light": {},
  "1280-dark": { colorScheme: "dark" },
  "390-light": { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  "zoom-200": { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
  forced: { forcedColors: "active", colorScheme: "dark" },
};
export async function expanded({ has, press }: Pick<Run, "has" | "press">): Promise<void> {
  if (await has("Expand")) {
    await press("Expand");
  }
}
export async function toThemes({ has, press }: Pick<Run, "has" | "press">): Promise<void> {
  if (!(await has("Themes"))) {
    await press("Settings");
  }
  await press("Themes");
}
export const backToList = async ({ page, has }: Driven): Promise<void> => {
  for (let tries = 0; tries < 4 && !(await has("Files")); tries += 1) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  assert.ok(await has("Files"));
};

export const longRefusal =
  "The levels stay, because somebody else is playing them now. Try it again when the round is over, or ask the person who made them.";
export async function showLevels(
  { page, press, has }: Pick<Run, "page" | "press" | "has">,
  count: number,
  isChanging = false,
): Promise<void> {
  await page.evaluate(
    ({ many, words, changes }) => {
      const { lists } = Reflect.get(globalThis, "screenFeedback");
      const acted: string[] = [];
      Reflect.set(globalThis, "acted", acted);
      const readAir = (): string => document.querySelector("#air")?.textContent ?? "";
      lists.read = () => [
        {
          id: "levels",
          title: "Levels",
          entries: Array.from({ length: many }, (_, at) => ({
            id: `l${at + 1}`,
            title: `Level ${at + 1}`,
            ...(changes && { description: readAir() }),
            actions: [
              { id: "load", title: "Load" },
              { id: "delete", title: "Delete", disabledReason: words },
            ],
          })),
        },
      ];
      const first = lists.firstAct ?? lists.act;
      lists.firstAct = first;
      lists.act = (list: string, entry: string, action: string) => {
        acted.push(`${action} ${entry}`);
        return first(list, entry, action);
      };
    },
    { many: count, words: longRefusal, changes: isChanging },
  );
  if (!(await has("Delete: Level 1"))) {
    await press("Page actions");
  }
  await page.evaluate("show()");
  await page.waitForTimeout(600);
}

export async function offerSaves(
  { page, press, has }: Pick<Run, "page" | "press" | "has">,
  titles: readonly string[],
): Promise<void> {
  await page.evaluate((all) => {
    const actions = [{ id: "delete", title: "Delete" }];
    let entries = all.map((title, at) => ({ id: `save-${at + 1}`, title, actions }));
    const acted: string[] = [];
    const lists = {
      read: () => [{ id: "saves", title: "Saved games", entries }],
      act(_list: string, entry: string): Promise<void> {
        acted.push(entry);
        entries = entries.filter(({ id }) => id !== entry);
        return Promise.resolve();
      },
    };
    const before = Reflect.get(globalThis, "screenFeedback");
    Object.assign(globalThis, { acted, screenFeedback: { ...before, lists } });
  }, titles);
  await page.waitForTimeout(600);
  if (!(await has(`Delete: ${titles[0]}`))) {
    await press("Page actions");
  }
  await page.waitForTimeout(400);
}

/** Drops a picture of 900 x 600 px into the field that has the focus. */
export async function dropNoise(root: ShadowRoot): Promise<void> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [900, 600];
  const pen = canvas.getContext("2d");
  for (let at = 0; at < 4000; at += 1) {
    if (pen) {
      pen.fillStyle = `hsl(${Math.random() * 360} 80% 50%)`;
      pen.fillRect(Math.random() * 900, Math.random() * 600, 40, 40);
    }
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(new File(blob ? [blob] : [], "noise.png", { type: "image/png" }));
  const options = { dataTransfer, bubbles: true, composed: true, cancelable: true };
  root.activeElement?.dispatchEvent(new DragEvent("drop", options));
}
