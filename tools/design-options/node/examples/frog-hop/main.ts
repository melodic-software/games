import { type Look, paint } from "./paint.ts";
import { leavesAt, middleRow, openStream } from "./rules.ts";

const canvas = document.querySelector<HTMLCanvasElement>("#stream");
const brush = canvas?.getContext("2d");
if (!brush) {
  throw new Error("This browser cannot paint the stream.");
}
const stream = openStream();
const held = new Set<string>();
const usual: Look = { water: "flat", frog: "moss", time: "noon" };
let look = usual;
let isResting = false;
let last = performance.now();

const longestStepInSeconds = 0.05;
const millisecondsPerSecond = 1000;

requestAnimationFrame(function next(now) {
  if (!isResting) {
    const lean = Number(held.has("KeyD")) - Number(held.has("KeyA"));
    stream.step(Math.min(longestStepInSeconds, (now - last) / millisecondsPerSecond), lean);
    paint(brush, { time: stream.time, leaves: leavesAt(stream.time), frog: stream.frog }, look);
  }
  last = now;
  requestAnimationFrame(next);
});

const looks: readonly Partial<Look>[] = [
  { water: "ripples" },
  { water: "ripples", time: "dusk" },
  { water: "glints" },
  { water: "glints", time: "dusk" },
  { time: "dusk" },
  { water: "ripples", frog: "orange" },
  { water: "ripples", frog: "spotted" },
];
let shown = 0;
addEventListener("keydown", ({ code, repeat }) => {
  held.add(code);
  if (code === "Space" && !repeat) {
    stream.hop();
  } else if (code === "KeyL" && !repeat) {
    look = { ...usual, ...looks[shown % looks.length] };
    shown += 1;
  } else if (code === "KeyB" && !repeat) {
    stream.begin();
  }
});
addEventListener("keyup", ({ code }) => held.delete(code));

const isFromHere = (address: string): boolean =>
  ["127.0.0.1", "localhost"].includes(new URL(address).hostname);
const answering = new URLSearchParams(location.search).get("look-round");

if (answering && isFromHere(answering)) {
  const { answerDesignRound }: typeof import("#in-game.ts") = await import(answering);
  const talk = answerDesignRound({
    begin(variant, startsAt, moment) {
      look = { ...usual, time: moment === "dusk" ? "dusk" : "noon", ...Object(variant) };
      isResting = false;
      stream.begin(startsAt === "middle" ? middleRow : 0);
    },
    change(variant) {
      look = { ...usual, time: look.time, ...Object(variant) };
    },
    press: () => stream.begin(),
    rest() {
      isResting = true;
      held.clear();
    },
  });
  talk.ready();
}
