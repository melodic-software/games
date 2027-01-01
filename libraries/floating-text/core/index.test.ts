import assert from "node:assert/strict";
import test from "node:test";

import { createFloatingTexts, defaultFloatingTextSettings, type FloatingText } from "./index.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const withSign = (total: number): string => `+${total}`;
const collectionTin = () => createFloatingTexts<string>(withSign);
const textsOf = (shown: readonly FloatingText<string>[]): readonly string[] =>
  shown.map(({ text }) => text);

test("donations shortly after each other read as one sum, and a later one starts again", () => {
  const donations = collectionTin();
  donations.addAmount(5, "tin");
  donations.advance(0.3);
  donations.addAmount(5, "tin");
  assert.deepEqual(textsOf(donations.advance(0)), ["+10"]);
  assert.deepEqual(textsOf(donations.advance(2)), []);
  donations.addAmount(5, "tin");
  assert.deepEqual(textsOf(donations.advance(0)), ["+5"]);
});

test("a donation never joins a plain text, or a sum that already fades", () => {
  const donations = collectionTin();
  donations.add("Thank you", "door");
  donations.addAmount(5, "tin");
  const { lifetimeSeconds, fadeOutSeconds } = defaultFloatingTextSettings;
  donations.advance(lifetimeSeconds - fadeOutSeconds / 2);
  donations.addAmount(3, "tin");
  assert.deepEqual(textsOf(donations.advance(0)), ["Thank you", "+5", "+3"]);
});

test("donations into two tins read as two sums, each at its own tin", () => {
  const donations = collectionTin();
  donations.addAmount(5, "left tin");
  donations.addAmount(3, "right tin");
  donations.addAmount(2, "left tin");
  assert.deepEqual(
    donations.advance(0).map(({ text, anchor }) => [text, anchor]),
    [
      ["+7", "left tin"],
      ["+3", "right tin"],
    ],
  );
});

test("no donation is lost or counted twice, whatever the time between them", () => {
  const random = mulberry32(99);
  const donations = collectionTin();
  const totals = new Map<number, number>();
  let given = 0;
  for (let round = 0; round < 3000; round += 1) {
    const amount = 1 + Math.floor(random() * 20);
    given += amount;
    donations.addAmount(amount, "tin");
    for (const { id, text } of donations.advance(0)) {
      totals.set(id, Number(text));
    }
    donations.advance(random() ** 3 * 1.5);
  }
  const counted = [...totals.values()].reduce((sum, total) => sum + total, 0);
  assert.ok(totals.size > 100 && totals.size < 2900, `${totals.size} sums`);
  assert.equal(counted, given);
});

test("a text appears small, overshoots its size, settles, and then fades while it stands high", () => {
  const notices = collectionTin();
  notices.add("Saved", "button");
  const { growSeconds, overshootScale, initialScale, riseDistance } = defaultFloatingTextSettings;
  const [first] = notices.advance(0);
  assert.deepEqual(first, {
    id: 0,
    text: "Saved",
    anchor: "button",
    rise: 0,
    scale: initialScale,
    opacity: 1,
  });
  assert.equal(notices.advance(growSeconds)[0]?.scale, overshootScale);
  const late = notices.advance(0.85)[0];
  assert.ok(late !== undefined && late.opacity > 0 && late.opacity < 1);
  assert.deepEqual([late.scale, late.rise], [1, riseDistance]);
});

test("a growing sum never sinks, and shows its full size again at each amount", () => {
  const donations = collectionTin();
  donations.addAmount(1, "tin");
  let rise = 0;
  for (let round = 0; round < 40; round += 1) {
    const [sum] = donations.advance(0.05);
    assert.ok(sum !== undefined && sum.rise >= rise, `round ${round}`);
    rise = sum.rise;
    if (round % 8 === 7) {
      donations.addAmount(1, "tin");
      assert.equal(donations.advance(0)[0]?.scale, defaultFloatingTextSettings.overshootScale);
    }
  }
});

test("many short frames show the same as one long frame", () => {
  const [smooth, slow] = [collectionTin(), collectionTin()];
  smooth.add("Saved", "button");
  slow.add("Saved", "button");
  for (let frame = 0; frame < 63; frame += 1) {
    smooth.advance(1 / 64);
  }
  assert.deepEqual(smooth.advance(1 / 64), slow.advance(1));
});

test("cleared texts are gone, and new ones get an id that was never used", () => {
  const notices = collectionTin();
  notices.add("Saved", "button");
  notices.clear();
  notices.add("Sent", "button");
  assert.deepEqual(
    notices.advance(0).map(({ id, text }) => [id, text]),
    [[1, "Sent"]],
  );
});

test("a text without any animation time stands still at full size", () => {
  const notices = createFloatingTexts<string>(withSign, {
    ...defaultFloatingTextSettings,
    growSeconds: 0,
    settleSeconds: 0,
    riseSeconds: 0,
  });
  notices.add("Saved", "button");
  const [notice] = notices.advance(0);
  assert.deepEqual([notice?.scale, notice?.rise], [1, defaultFloatingTextSettings.riseDistance]);
});
