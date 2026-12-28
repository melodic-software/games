import { type Chance, drawChance, stateCount } from "./random.logic.ts";

export const ticksPerSecond = 120;
export const field = { width: 800, height: 600 };
export const reach = 34;
const speed = 320 / ticksPerSecond;

interface Place {
  x: number;
  y: number;
}

export interface Play {
  readonly chance: Chance;
  readonly ring: Place;
  light: Place;
  reached: number;
}

export interface Steering {
  readonly right: number;
  readonly down: number;
}

function placeLight(chance: Chance): Place {
  return {
    x: reach + drawChance(chance) * (field.width - 2 * reach),
    y: reach + drawChance(chance) * (field.height - 2 * reach),
  };
}

export function beginPlay(seed: number): Play {
  const chance = { state: seed % stateCount };
  return {
    chance,
    ring: { x: field.width / 2, y: field.height / 2 },
    light: placeLight(chance),
    reached: 0,
  };
}

export function advancePlay(play: Play, steering: Steering): void {
  const { ring, light } = play;
  ring.x = Math.min(field.width, Math.max(0, ring.x + steering.right * speed));
  ring.y = Math.min(field.height, Math.max(0, ring.y + steering.down * speed));
  const right = light.x - ring.x;
  const down = light.y - ring.y;
  if (right * right + down * down < reach * reach) {
    play.reached += 1;
    play.light = placeLight(play.chance);
  }
}
