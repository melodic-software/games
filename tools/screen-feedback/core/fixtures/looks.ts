import * as fc from "fast-check";

import { type Lines, lookOn } from "../look.ts";
import { type Look, type LookName, lookRules, type Rule } from "../look-rules.ts";
import { schemeOf } from "../page-colors.ts";
import { valuesAtStart } from "../settings.ts";
import type { PageSeen } from "../theme-colors.ts";

export const color = fc
  .integer({ min: 0, max: 0xff_ff_ff })
  .map((n) => `#${n.toString(16).padStart(6, "0")}`);

function valuesOf(rule: Rule): fc.Arbitrary<unknown> {
  if ("oneOf" in rule) {
    return fc.constantFrom(...rule.oneOf.map((one) => one.const));
  }
  if ("minimum" in rule) {
    const { minimum, maximum, multipleOf: step } = rule;
    const places = fc.integer({ min: 0, max: (maximum - minimum) / step });
    return places.map((place) => minimum + step * place);
  }
  return color;
}
const each = (wanted: (name: LookName, rule: Rule) => boolean) =>
  Object.fromEntries(
    lookRules
      .filter(([name, rule]) => wanted(name, rule))
      .map(([name, rule]) => [name, valuesOf(rule)]),
  );
const some = (wanted: Parameters<typeof each>[0]): fc.Arbitrary<Partial<Look>> =>
  fc.record(each(wanted), { requiredKeys: [], noNullPrototype: true });
const isByHand = (rule: Rule): boolean => "anyOf" in rule;
export const someColorsByHand = some((_name, rule) => isByHand(rule));
export const anyTheme = some(() => true);
export const lookWithoutColorsByHand: fc.Arbitrary<Look> = fc
  .record(each((name, rule) => !isByHand(rule) && name !== "opacity"))
  .map((look) => ({ ...valuesAtStart, ...look }));

export const page: fc.Arbitrary<PageSeen & { readonly grounds: readonly string[] }> = fc
  .record(
    {
      ground: color,
      text: color,
      accent: color,
      onAccent: color,
      corner: fc.nat(30),
      font: fc.constant("Verdana"),
    },
    { requiredKeys: ["ground"] },
  )
  .chain((style) =>
    fc.record({
      style: fc.constant(style),
      colorScheme: fc.constant(schemeOf(style.ground)),
      grounds: color.map((other) => [style.ground, other]),
    }),
  );
export const always = { seed: 7, numRuns: 1500 };

export const linesOn = (seen: PageSeen, look: Partial<Look>): Lines =>
  lookOn(seen, { ...valuesAtStart, ...look });
