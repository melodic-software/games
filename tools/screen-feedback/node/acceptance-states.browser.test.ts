import assert from "node:assert/strict";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { BrowserContextOptions } from "playwright-core";

import { type Driven, drivenAt } from "./fixtures/acceptance.ts";
import {
  type Box,
  differenceIn,
  faultsOfRing,
  type Picture,
  ringOf,
} from "./fixtures/acceptance-pixels.ts";
import { pictureIn } from "./fixtures/acceptance-png.ts";
import { faultsIn } from "./fixtures/faults.ts";

const folder = join(process.env.ACCEPTANCE_PICTURES ?? "/tmp/acceptance-pictures", "states");
const states = ["rest", "hover", "pressed", "focus"] as const;
const looks: Readonly<Record<string, BrowserContextOptions>> = {
  light: {},
  dark: { colorScheme: "dark" },
  forced: { forcedColors: "active", colorScheme: "dark" },
};
interface Control {
  readonly at: number;
  readonly name: string;
  readonly isOff: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const controlsNow = ({ person }: Driven): Promise<Control[]> =>
  person.look((root) => {
    const all = [
      ...root.querySelectorAll<HTMLElement>(
        "button, textarea, input, a[href], summary, [tabindex='0']",
      ),
    ];
    return all.flatMap((one, at) => {
      one.dataset.acceptance = String(at);
      const { x, y, width, height } = one.getBoundingClientRect();
      const isSeen =
        one.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        width > 3 &&
        one.contains(root.elementFromPoint(x + width / 2, y + height / 2));
      const name = (
        one.ariaLabel ||
        one.textContent ||
        one.getAttribute("placeholder") ||
        one.className
      ).trim();
      const isOff = one.matches(":disabled, [aria-disabled=true]");
      return isSeen && width < 500 && height < 200
        ? [{ at, name: name.slice(0, 40), isOff, x, y, width, height }]
        : [];
    });
  });

type State = (typeof states)[number];
const away = { x: 4, y: 796 };

async function enter(
  state: State,
  { page, person }: Driven,
  { at, x, y, width, height }: Control,
): Promise<void> {
  await page.mouse.move(away.x, away.y);
  if (state === "hover" || state === "pressed") {
    await page.mouse.move(x + width / 2, y + height / 2);
  }
  if (state === "pressed") {
    await page.mouse.down();
  }
  if (state === "focus") {
    const focus = `(root) => { root.activeElement?.blur(); root.querySelector('[data-acceptance="${at}"]')?.focus({ focusVisible: true, preventScroll: true }); }`;
    await person.look({ toString: () => focus } as never);
  }
  await page.waitForTimeout(260);
}
async function leave(state: State, { page }: Driven): Promise<void> {
  if (state === "pressed") {
    await page.mouse.move(away.x, away.y);
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
}
function measure(
  { note }: Driven,
  { name, x, y, width, height, isOff }: Control,
  { rest, hover, pressed, focus }: Partial<Record<State, Picture>>,
  clip: { readonly x: number; readonly y: number; readonly width: number },
): void {
  if (!rest || !hover || !pressed || !focus) {
    note(`NOT MEASURED ${name}`);
    return;
  }
  const scale = rest.width / clip.width;
  const box: Box = {
    left: x - clip.x,
    top: y - clip.y,
    right: x - clip.x + width,
    bottom: y - clip.y + height,
  };
  const ring = ringOf(rest, focus, box, scale);
  const changes = { hover, pressed, focus };
  const change = Object.fromEntries(
    Object.entries(changes).map(([state, now]) => {
      const { count, contrast } = differenceIn(now, rest, box, scale);
      const share = count / (width * height * scale ** 2);
      return [state, { share: Number(share.toFixed(3)), contrast: Number(contrast.toFixed(2)) }];
    }),
  );
  appendFileSync(
    join(folder, "measured.jsonl"),
    `${JSON.stringify({ name, isOff, width, height, ring, change })}\n`,
  );
  const faults = [
    ...faultsOfRing(ring),
    ...(change["hover"]?.share === 0 ? ["the pointer on it changes nothing"] : []),
    ...(differenceIn(pressed, hover, box, scale).count === 0
      ? ["a press on it looks like the pointer on it"]
      : []),
  ];
  for (const fault of isOff ? [] : faults) {
    note(`STATE ${name}: ${fault}`);
  }
}
async function rowOf(
  run: Driven,
  control: Control,
  noteFaults: (when: string) => Promise<void>,
): Promise<string> {
  const { page, person } = run;
  const { name, x, y, width, height, isOff } = control;
  const clip = {
    x: Math.max(0, Math.floor(x - 14)),
    y: Math.max(0, Math.floor(y - 14)),
    width: Math.ceil(width + 28),
    height: Math.ceil(height + 28),
  };
  const cells: string[] = [];
  const pictures: Partial<Record<State, Picture>> = {};
  await person.look((root) => (root.activeElement as HTMLElement | null)?.blur());
  for (const state of states) {
    await enter(state, run, control);
    const shot = await page.screenshot({ clip });
    pictures[state] = pictureIn(shot);
    cells.push(
      `<td><img src="data:image/png;base64,${shot.toString("base64")}" style="width: ${clip.width * 1.25}px"></td>`,
    );
    if (state === "hover") {
      await noteFaults(`hover on ${name}`);
    }
    await leave(state, run);
  }
  await person.look((root) => (root.activeElement as HTMLElement | null)?.blur());
  measure(run, control, pictures, clip);
  return `<tr><th>${name.replaceAll("<", "&lt;")}${isOff ? " (off)" : ""}</th>${cells.join("")}</tr>`;
}
async function sheet(run: Driven, name: string): Promise<void> {
  const { page, person, note } = run;
  const faults = new Set<string>();
  const noteFaults = async (when: string): Promise<void> => {
    const now = await person.look(faultsIn);
    for (const fault of now.filter((one) => !faults.has(one))) {
      faults.add(fault);
      note(`${name}, ${when}: ${fault}`);
    }
  };
  const rows: string[] = [];
  for (const control of await controlsNow(run)) {
    rows.push(await rowOf(run, control, noteFaults));
  }
  const other = await page.context().newPage();
  await other.emulateMedia({ forcedColors: "none", colorScheme: "light" });
  for (let from = 0; from < rows.length; from += 14) {
    const heads = states.map((one) => `<th>${one}</th>`).join("");
    await other.setContent(
      `<style>body { background: #888; font: 13px sans-serif } td, th { padding: 4px 8px; text-align: left; vertical-align: middle } th { width: 170px; color: #fff }</style><table><tr><th>${name}</th>${heads}</tr>${rows.slice(from, from + 14).join("")}</table>`,
    );
    await other.locator("table").screenshot({ path: join(folder, `${name}-${from / 14 + 1}.png`) });
  }
  await other.close();
}

for (const [look, options] of Object.entries(looks)) {
  test(`states of the keys, ${look}`, { timeout: 900_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    mkdirSync(folder, { recursive: true });
    const run = await drivenAt(cleanUp, `states/${look}`, "/acceptance/plants", {
      deviceScaleFactor: 2,
      ...options,
    });
    const { page, press, person, write, hit, on, step, note } = run;
    const view = async (name: string, act: () => Promise<unknown>): Promise<void> => {
      await step(name, act);
      await sheet(run, `${look}-${name}`).catch((error: Error) =>
        note(`NO SHEET ${name}: ${error.message.slice(0, 300)}`),
      );
    };
    await view("empty", () => person.sees("Offline"));
    await step("write", async () => {
      await press("Point");
      await person.mayMark();
      await hit(await on("#new"));
      await person.sees("Add");
      await write("Wider");
    });
    await view("editor", async () => undefined);
    await step("list", async () => {
      await press("Add");
      await person.seesNoLonger("Send now");
      await press("Whole page");
      await write("Calm");
      await press("Add");
      await press("Send all");
      await run.hears();
      await run.replies(["c1", "question", "How wide?"], ["c2", "done", "It is wider"]);
      await press("Point");
      await person.mayMark();
      await hit(await on("#title"));
      await person.sees("Add");
      await write("Which week?");
      await press("Add");
      await page.keyboard.press("Escape");
    });
    await view("list", async () => undefined);
    await view("conversation", () => press("1"));
    await step("closed", () => press("Close"));
    await view("settings", () => press("Settings"));
    await step("settings closed", () => press("Settings"));
    await view("files", () => press("Files"));
    assert.deepEqual(run.failed(), []);
  });
}
