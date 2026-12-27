import { randomInt } from "node:crypto";

/** The same things, in an order that nobody can foresee. */
export function inRandomOrder<Thing>(things: readonly Thing[]): Thing[] {
  const dealt = [...things];
  for (let last = dealt.length - 1; last > 0; last -= 1) {
    dealt.push(...dealt.splice(randomInt(last + 1), 1));
  }
  return dealt;
}
