import { drawPlay } from "./play/play.picture.ts";
import { advancePlay, beginPlay, ticksPerSecond } from "./play/play.rules.ts";

const canvas = document.querySelector("canvas");
const pen = canvas?.getContext("2d");
const reached = document.querySelector("output");
if (!pen || !reached) {
  throw new Error("The page has no canvas to draw on.");
}

const light = new Image();
light.src = new URL("./art/light.svg", import.meta.url).href;

const held = new Set<string>();
addEventListener("keydown", (event) => {
  held.add(event.key);
});
addEventListener("keyup", (event) => {
  held.delete(event.key);
});
addEventListener("blur", () => {
  held.clear();
});

const direction = (less: string, more: string): number =>
  Number(held.has(more)) - Number(held.has(less));

const play = beginPlay(Date.now());
const tickLength = 1000 / ticksPerSecond;
let previous = performance.now();
let waiting = 0;

function drawFrame(now: number): void {
  waiting += Math.min(now - previous, 250);
  previous = now;
  while (waiting >= tickLength) {
    waiting -= tickLength;
    advancePlay(play, {
      right: direction("ArrowLeft", "ArrowRight"),
      down: direction("ArrowUp", "ArrowDown"),
    });
  }
  if (pen && reached) {
    drawPlay(pen, play, light);
    reached.textContent = String(play.reached);
  }
  requestAnimationFrame(drawFrame);
}
requestAnimationFrame(drawFrame);
