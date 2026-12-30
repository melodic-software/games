import type { Tool } from "../../slice.ts";
import { describeArrow } from "../../surface/describe.ts";
import { arrowPath } from "../../surface/look-at.ts";
import { thingAt } from "../../surface/things.ts";

/** Leads from one thing to another. The mark is on what it points at. */
export const arrow: Tool = {
  name: "arrow",
  icon: { name: "arrow", lines: "M3 13 13 3M6.6 3H13v6.4" },
  takesClick: false,
  draw: ([first, ...others]) => arrowPath(first, others.at(-1) ?? first),
  mark([first, ...others], host) {
    const last = others.at(-1) ?? first;
    const [from, to] = [thingAt(first, host), thingAt(last, host)];
    return from && to && describeArrow({ thing: from, point: first }, { thing: to, point: last });
  },
};
