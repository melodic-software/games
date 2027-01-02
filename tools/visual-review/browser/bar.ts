import {
  button,
  type KeyAction,
  make,
  type OwnIcon,
  radioGroup,
  say,
} from "@melodic-software/design-system";

import type { Change, Scheme } from "../core/review.ts";
import { word } from "./strings.ts";
import type { Showing, Viewer } from "./viewer.ts";

interface Given {
  readonly viewer: Viewer;
  readonly count: number;
  readonly step: (by: number) => void;
  readonly chooseScheme: (scheme: Scheme) => void;
}
interface Shown {
  readonly change: Change;
  readonly number: number;
  readonly scheme: Scheme | undefined;
}

const glass = "M7 2.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8M10.3 10.3l3.3 3.3";
const closer: OwnIcon = { name: "closer", lines: `${glass}M5 7h4M7 5v4` };
const further: OwnIcon = { name: "further", lines: `${glass}M5 7h4` };
const next: OwnIcon = { name: "next", lines: "M6 3l5 5-5 5" };
const zoomStep = 1.5;
const panStep = 0.12;
const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

const schemeWords: Readonly<Record<Scheme, string>> = {
  dark: word("scheme.dark"),
  light: word("scheme.light"),
  forced: word("scheme.forced"),
};
const showingWords: Readonly<Record<Showing, string>> = {
  both: word("showing.both"),
  before: word("side.before"),
  after: word("side.after"),
};
export const wordsOf = (scheme: Scheme | undefined): string => (scheme ? schemeWords[scheme] : "");

/** What is compared, and the keys that move from one change to the next and closer to the pictures. */
export function openBar({ viewer, count, step, chooseScheme }: Given) {
  const { looking } = viewer;
  const title = make("h1", { class: "title" });
  const words = make("p");
  const place = make("span", { class: "figures", role: "status" });
  const percent = make("span", { class: "percent figures" });
  const schemes = make("div");
  const views = radioGroup<Showing>({
    name: word("showing.title"),
    now: viewer.showing,
    options: (["both", "before", "after"] as const).map((value) => ({
      value,
      words: showingWords[value],
      help: word(value === "both" ? "showing.bothHelp" : "showing.switchHelp"),
    })),
    choose: viewer.showOnly,
  });
  function showOnly(next: Showing): void {
    viewer.showOnly(next);
    views.show(next);
  }
  const back = button(
    { words: word("change.previous"), icon: "back", shortcut: "←" },
    () => step(-1),
    "small",
  );
  const on = button(
    { words: word("change.next"), icon: next, shortcut: "→" },
    () => step(1),
    "small",
  );
  const change = button(
    { words: word("zoom.change"), icon: "search", shortcut: "G" },
    viewer.zoomToChange,
    "small",
  );
  const steps = make("div", { class: "keys" }, back, place, on);
  const isStepping = (): boolean => !steps.hidden;
  const pictures = word("keys.pictures");
  const keys: readonly KeyAction[] = [
    {
      keys: ["ArrowLeft", "PageUp"],
      shown: "←",
      does: word("change.previous"),
      group: word("keys.changes"),
      isReady: isStepping,
      press: () => step(-1),
    },
    {
      keys: ["ArrowRight", "PageDown"],
      shown: "→",
      does: word("change.next"),
      group: word("keys.changes"),
      isReady: isStepping,
      press: () => step(1),
    },
    {
      keys: ["t"],
      shown: "T",
      does: word("showing.switch"),
      group: pictures,
      isReady: () => viewer.isPaired,
      press: () => showOnly(viewer.showing === "after" ? "before" : "after"),
    },
    {
      keys: ["s"],
      shown: "S",
      does: word("showing.both"),
      group: pictures,
      isReady: () => viewer.isPaired,
      press: () => showOnly("both"),
    },
    {
      keys: ["g"],
      shown: "G",
      does: word("zoom.change"),
      group: pictures,
      isReady: () => viewer.hasArea,
      press: viewer.zoomToChange,
    },
    {
      keys: ["1"],
      shown: "1",
      does: word("zoom.fullSize"),
      group: pictures,
      press: viewer.showFullSize,
    },
    {
      keys: ["0"],
      shown: "0",
      does: word("zoom.fit"),
      group: pictures,
      press: () => looking.showWhole(),
    },
    {
      keys: ["+", "="],
      shown: "+",
      does: word("zoom.closer"),
      group: pictures,
      repeats: true,
      press: () => looking.zoomAt(zoomStep),
    },
    {
      keys: ["-"],
      shown: "−",
      does: word("zoom.further"),
      group: pictures,
      repeats: true,
      press: () => looking.zoomAt(1 / zoomStep),
    },
    {
      keys: arrows.map((key) => `Shift+${key}`),
      shown: word("key.shiftArrows"),
      does: word("keys.move"),
      group: pictures,
      repeats: true,
      press({ key }) {
        const across = Number(key === "ArrowRight") - Number(key === "ArrowLeft");
        const down = Number(key === "ArrowDown") - Number(key === "ArrowUp");
        viewer.slide(across * panStep, down * panStep);
      },
    },
  ];
  const content = make(
    "div",
    { class: "controls" },
    make("div", { class: "about" }, title, " ", words),
    steps,
    make(
      "div",
      { class: "keys" },
      change,
      button(
        { words: "", icon: further, name: word("zoom.further") },
        () => looking.zoomAt(1 / zoomStep),
        "small",
      ),
      percent,
      button(
        { words: "", icon: closer, name: word("zoom.closer") },
        () => looking.zoomAt(zoomStep),
        "small",
      ),
      button({ words: word("zoom.fullSize"), shortcut: "1" }, viewer.showFullSize, "small"),
      button({ words: word("zoom.fit"), shortcut: "0" }, () => looking.showWhole(), "small"),
    ),
    views.node,
    schemes,
  );
  const node = make("footer", { class: "panel takes-hands" }, content);

  return {
    node,
    keys,
    showOnly,
    showSteps(isWanted: boolean): void {
      steps.hidden = !isWanted;
    },
    showZoom(now: number): void {
      say(percent, word("zoom.percent", { percent: now }));
    },
    show({ change: { title: called, words: about, pairs }, number, scheme }: Shown): void {
      say(title, called);
      say(words, about || word("zoom.help"));
      say(place, word("change.place", { number, count }));
      back.disabled = number === 1;
      on.disabled = number === count;
      change.hidden = !viewer.hasArea;
      views.node.hidden = !viewer.isPaired;
      const offered = pairs.flatMap((pair) => pair.scheme ?? []);
      schemes.replaceChildren(
        ...(scheme && offered.length > 1
          ? [
              radioGroup({
                name: word("scheme.title"),
                now: scheme,
                options: offered.map((value) => ({ value, words: wordsOf(value) })),
                choose: chooseScheme,
              }).node,
            ]
          : []),
      );
    },
  };
}
