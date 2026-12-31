import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { isAlike, patternAlike } from "./alike.ts";

test("a number that counts makes no other text, and another word does", () => {
  for (const [one, other] of [
    ["Score 9", "Score 10"],
    ["$999.00", "$1,000.00"],
    ["9:59", "10:00"],
    ["Ann 3 of 8", "Ann 4 of 8"],
    ["٣ نقاط", "٤ نقاط"],
  ] as const) {
    assert.ok(isAlike(one, other), one);
  }
  for (const [one, other] of [
    ["Ann 12", "Bob 12"],
    ["Score 9", "Score"],
    ["Bay 1", "Bay 1 2"],
    ["Late", "late"],
  ] as const) {
    assert.ok(!isAlike(one, other), one);
  }
});

test("words are found between the same words, whatever the numbers in all of them are", async () => {
  const words = fc.stringMatching(/^[A-Za-z .*+?()[\]\\$^|/-]{1,12}$/);
  const amount = fc.nat({ max: 100_000 });
  const pieces = fc.record({
    before: words,
    own: words,
    after: words,
    was: fc.tuple(amount, amount, amount),
    now: fc.tuple(amount, amount, amount),
  });
  await fc.assert(
    fc.property(pieces, ({ before, own, after, was, now }) => {
      const textWith = ([a, b, c]: readonly [number, number, number]) => ({
        prefix: `@${before}${a} `,
        exact: `#${own}${b}`,
        suffix: ` ${c}${after}@`,
      });
      const quote = { type: "TextQuoteSelector", ...textWith(was) } as const;
      const { prefix, exact, suffix } = textWith(now);
      const page = `Top 1 ${prefix}${exact}${suffix} end 2`;
      const found = [...page.matchAll(patternAlike(quote, "g"))];
      assert.deepEqual(
        found.map((one) => [one.index, one[0]]),
        [[page.indexOf(prefix) + prefix.length, exact]],
      );
      const others = page.replace("#", "!");
      assert.equal(others.search(patternAlike(quote, "g")), -1);
    }),
  );
});
