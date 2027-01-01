import type { Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { describeArrow } from "../../surface/describe.ts";
import { arrowPath } from "../../surface/look-at.ts";
import { thingAt } from "../../surface/things.ts";

export const arrow: Tool = {
  name: "arrow",
  icon: { name: "arrow", lines: "M3 13 13 3M6.6 3H13v6.4" },
  title: word("tool.arrow"),
  help: word("tool.arrowHelp"),
  letter: "A",
  takesClick: false,
  makesBox: false,
  draw: ([first, ...others]) => arrowPath(first, others.at(-1) ?? first),
  mark([first, ...others], from, host) {
    const last = others.at(-1) ?? first;
    const to = thingAt(last, host);
    return to && describeArrow({ thing: from, point: first }, { thing: to, point: last });
  },
};
