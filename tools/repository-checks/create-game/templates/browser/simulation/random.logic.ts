export const stateCount = 4_294_967_296;
const multiplier = 1_664_525;
const increment = 1_013_904_223;

/** The same seed always gives the same luck, so any run can be repeated. */
export interface Chance {
  state: number;
}

/** From 0 up to, but not including, 1. */
export function drawChance(chance: Chance): number {
  chance.state = (chance.state * multiplier + increment) % stateCount;
  return chance.state / stateCount;
}
