import {
  type Box,
  cap,
  clamp,
  countBadge,
  curtain,
  frames,
  icon,
  isStill,
  type KeyAction,
  keepDrafts,
  keepInside,
  keyHelp,
  lever,
  make,
  openMenu,
  openScreen,
  placeBeside,
  quietKey,
  reasonOf,
  saving,
  say,
  setLatched,
  slider,
  softEnd,
  tokenOf,
  unitOf,
  wheel,
  windowBox,
  withinTime,
} from "@melodic-software/design-system";

import { lastStep, paintNight, shipBox } from "./night.ts";

const typingPauseMilliseconds = 400;
const stepsOfTheCover = 6;
const firstHour = 19;
const hoursOfADay = 24;

const canvas = document.querySelector("canvas") as HTMLCanvasElement;
const styles = new URL("./page.css", import.meta.url).href;
const screen = openScreen({ name: "lighthouse", styles: [styles] });
const cover = curtain({ title: "Lighthouse" });
screen.add(cover.node);

const lamp = { isLit: true, strength: 70, turn: 12, weather: "clear" as "clear" | "fog" };
const night = screen.drawing(() => {
  const color = (name: string): string => tokenOf(screen.host, name);
  paintNight(canvas, lamp, { color, unit: unitOf(screen.host) });
});

const strength = slider({
  name: "Strength of the light",
  scale: { min: 0, max: 100, step: 1 },
  now: lamp.strength,
  usual: 50,
  read: (value) => `${value} percent`,
  backName: "Usual strength",
  change: (value) => {
    lamp.strength = value;
    night.wish();
  },
});
const weather = lever({
  name: "Weather",
  options: [
    { value: "clear", words: "Clear" },
    { value: "fog", words: "Fog" },
  ],
  now: lamp.weather,
  choose: (value) => {
    lamp.weather = value;
    night.wish();
  },
});
const turnBy = (steps: number): void => {
  lamp.turn = clamp(lamp.turn + steps, 0, lastStep);
  showTurn();
  night.wish();
};
const turning = wheel({
  name: "Direction of the light",
  ribsAcross: 24,
  turn: turnBy,
  keys: { ArrowLeft: -1, ArrowRight: 1 },
});
const showTurn = (): void =>
  turning.show({
    place: lamp.turn,
    first: 0,
    last: lastStep,
    words: `Step ${Math.round(lamp.turn)} of ${lastStep}`,
    marks: [
      { at: 0, words: "West" },
      { at: lastStep, words: "East" },
    ],
  });

const light = cap({ words: "Lamp", shortcut: "Space" }, () => switchLamp(), "latch");
const switchLamp = (): void => {
  lamp.isLit = !lamp.isLit;
  setLatched(light, lamp.isLit);
  night.wish();
};
setLatched(light, lamp.isLit);

const trouble = make("p", { role: "status" });
const drafts = keepDrafts("lighthouse ", (words) => say(trouble, words));
const keeper = saving<string>({
  send: (words) =>
    withinTime({ milliseconds: 1000 }, async () => localStorage.setItem("lighthouse log", words)),
});
const note = drafts.draftField("log", {
  rows: 2,
  "aria-label": "Log",
  placeholder: "Write a line",
});
note.addEventListener("input", () => keeper.give(note.value, typingPauseMilliseconds));

const names = ["Tern", "Gannet", "Puffin", "Curlew", "Avocet", "Dunlin", "Knot", "Plover"];
const nights = ["Monday", "Tuesday", "Wednesday"];
const passed = nights.flatMap((night, late) =>
  names.map((name, index) => ({
    words: `${name}, ${night}`,
    time: `${(firstHour + late + index) % hoursOfADay}:15`,
  })),
);
const ships = make(
  "ul",
  { class: "ships glass", tabindex: 0, "aria-label": "Ships" },
  ...passed.map(({ words, time }) =>
    make("li", {}, words, make("span", { class: "figures" }, time)),
  ),
);
softEnd(ships);

const passedBy = countBadge();
passedBy.show(passed.length);

const more = cap({ words: "Signals", icon: "down" }, () =>
  openMenu(more, "Signals", [
    { words: "Two short", note: "Come closer", choose: () => say(answer, "Two short.") },
    { words: "One long", note: "Stay away", choose: () => say(answer, "One long.") },
  ]),
);
const answer = make("p", {}, "She waits for a signal.");
const card = make(
  "div",
  { class: "card sheet", role: "group", "aria-label": "The ship" },
  make("h2", { class: "title" }, "Tern"),
  answer,
  make("div", { class: "row" }, more, cap({ words: "Let her in", icon: "best" }, letIn, "go")),
);
function letIn(): void {
  say(answer, reasonOf(new Error("The harbor is full until six.")));
  keepInside(card, { room: roomBetween(), gap: unitOf(card) });
}

const actions: KeyAction[] = [
  { keys: [" "], shown: "Space", does: "Lamp on or off", group: "Lamp", press: switchLamp },
  {
    keys: ["ArrowLeft", "ArrowRight"],
    shown: "← →",
    does: "Turn the light",
    group: "Lamp",
    repeats: true,
    press: ({ key }) => turnBy(key === "ArrowLeft" ? -1 : 1),
  },
  { keys: ["k"], shown: "K", does: "All keys", group: "Help", press: () => help.open() },
];
const help = keyHelp({ actions, comfort: screen.comfort });
screen.listen(actions);

const controls = make(
  "section",
  { class: "controls panel takes-hands", "aria-label": "Lamp" },
  make("div", { class: "row" }, icon("spot"), make("h2", { class: "title" }, "Lighthouse")),
  make(
    "div",
    { class: "row" },
    light,
    cap({ words: "", icon: "reset", name: "Middle" }, middle, "square"),
  ),
  make("div", { class: "named" }, "Strength", strength.node),
  make("label", {}, "Direction", turning.node),
  make("label", {}, "Weather", weather.node),
);
function middle(): void {
  turnBy(lastStep / 2 - lamp.turn);
}
const log = make(
  "section",
  { class: "log panel takes-hands", "aria-label": "Ships" },
  make("h3", { class: "row" }, "Ships of this week", passedBy.node),
  ships,
  note,
  make("div", { class: "row" }, keeper.node, trouble),
);
const bar = make(
  "div",
  { class: "bar panel takes-hands" },
  quietKey({ words: "Keys", shortcut: "K", icon: "keys" }, () => help.open()),
  make("hr"),
  make("span", { class: "notice" }, "Press a control. The light follows."),
);
screen.add(controls, log, bar, card, help.node);

function roomBetween(): Box {
  const { bottom } = windowBox();
  const { right } = controls.getBoundingClientRect();
  return { left: right, right: log.getBoundingClientRect().left, top: 0, bottom };
}
function layOut(): void {
  const gap = unitOf(card);
  placeBeside(card, { things: [shipBox(canvas, gap)], room: roomBetween(), gap });
  night.wish();
}

await screen.ready;
showTurn();
layOut();
addEventListener("resize", layOut);
const steps = isStill(screen.host) ? 1 : stepsOfTheCover;
for (let step = 1; step <= steps; step += 1) {
  await cover.tell("Lighting the lamp", step / steps);
}
await frames();
cover.rise();
