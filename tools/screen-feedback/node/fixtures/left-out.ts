import type { Slice } from "../../browser/slice.ts";
import { comments } from "../../browser/slices/comments/comments.ts";
import { aboutTool, aboutToolKey } from "../../browser/slices/point/about-tool.ts";
import { settings } from "../../browser/slices/settings/settings.ts";
import { thread } from "../../browser/slices/thread/thread.ts";
import { slicesWithAgent } from "../../browser/slices.ts";

interface LeftOut {
  readonly name: string;
  readonly gone: readonly Slice[];
  readonly slices: readonly Slice[];
}
const insideOf = (one: Slice) => ("inside" in one && one.inside) || [];
const windowOf = (one: Slice) => (insideOf(one).includes(thread) ? comments : settings);
const nameOf = (one: Slice): string => {
  if (insideOf(one).length > 0) {
    return windowOf(one).name;
  }
  return "name" in one ? one.name : "callouts";
};
const goingWith = (one: Slice): readonly Slice[] =>
  one === aboutTool || one === aboutToolKey ? [aboutTool, aboutToolKey] : [one, ...insideOf(one)];

const without = (gone: readonly Slice[]): readonly Slice[] =>
  slicesWithAgent
    .filter((one) => !gone.includes(one))
    .map((one) => {
      const inside = insideOf(one);
      const left = inside.filter((part) => !gone.includes(part));
      return left.length < inside.length ? windowOf(one)(left) : one;
    });

export const leftOut: readonly LeftOut[] = slicesWithAgent
  .flatMap((one) => [one, ...insideOf(one)])
  .filter((one) => one !== aboutToolKey)
  .map((one) => {
    const gone = goingWith(one);
    return { name: nameOf(one), gone, slices: without(gone) };
  });
