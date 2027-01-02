import assert from "node:assert/strict";
import { test } from "node:test";

import { newComment } from "../core/annotation.ts";
import { target } from "../core/fixtures/conversation.ts";
import type { Target } from "../core/generated/feedback-log.ts";
import { objectNamed } from "../core/selectors.ts";
import { svgOf } from "../core/shapes.ts";
import { nameOfMark, nameOfThing } from "./name-of-mark.ts";

test("a thing without words has the last step of its path as its name", () => {
  const nameAt = (value: string): string =>
    nameOfThing({ selector: [{ type: "CssSelector", value }] });
  assert.equal(nameAt("#list > li:nth-of-type(2)"), "li");
  assert.equal(nameAt('main > [data-testid="Save\\ file"]'), '[data-testid="Save\\ file"]');
});

test("an object that a page draws has its own name, and a part of an element has none", () => {
  const point = {
    kind: "point",
    points: [{ x: 9, y: 9 }],
    size: { width: 90, height: 90 },
  } as const;
  const refinedBy = { type: "SvgSelector", value: svgOf(point) } as const;
  const nameOn = (...covers: NonNullable<Target["sf:covers"]>): string =>
    nameOfMark(
      newComment({
        ...target(1),
        selector: [{ type: "CssSelector", value: "#model", refinedBy }],
        "sf:covers": covers,
      }),
    );
  assert.equal(nameOn(objectNamed({ name: "Front wheel" })), "Front wheel");
  const part = { selector: [{ type: "CssSelector", value: "#model > path" }] } as const;
  assert.equal(nameOn({ selector: [...part.selector] }), "A point in model");
});
