import assert from "node:assert/strict";
import test from "node:test";

import { advancePlay, beginPlay, type Play } from "./play.rules.ts";

function steerToLight(play: Play): void {
  const steering = {
    right: Math.sign(Math.round(play.light.x - play.ring.x)),
    down: Math.sign(Math.round(play.light.y - play.ring.y)),
  };
  advancePlay(play, steering);
}

function playFor(seed: number, ticks: number): Play {
  const play = beginPlay(seed);
  for (let tick = 0; tick < ticks; tick += 1) {
    steerToLight(play);
  }
  return play;
}

test("reaching the light counts, and the light moves", () => {
  const play = playFor(7, 2000);
  assert.ok(play.reached > 0);
  assert.notDeepEqual(play.light, beginPlay(7).light);
});

test("the same seed gives the same run", () => {
  assert.deepEqual(playFor(7, 2000), playFor(7, 2000));
  assert.notDeepEqual(playFor(7, 2000), playFor(8, 2000));
});
