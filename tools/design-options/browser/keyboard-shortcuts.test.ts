import assert from "node:assert/strict";
import { test } from "node:test";

import type { Plan } from "../core/plan.ts";
import {
  plannedOption,
  plannedQuestion,
  plannedShow,
  planWith,
} from "../node/fixtures/prepared-round.ts";
import { keyTable, otherKeys } from "./keyboard-shortcuts.ts";

function keysOf(plan: Plan): readonly string[] {
  const nothing = (): void => undefined;
  const does = new Proxy({}, { get: () => nothing }) as Parameters<typeof keyTable>[1];
  const now = () => ({
    isAnswering: true,
    isPlaying: false,
    isFinished: false,
    canUndo: true,
    canPlay: true,
    canGoBack: true,
    hasMoments: true,
    hasToday: true,
    hasPictures: true,
    hasPages: true,
  });
  return [...keyTable(plan, does, now), ...otherKeys(plan)].map(({ shown }) => shown ?? "");
}

test("The list of keys had keys that did nothing in this round.", () => {
  const ofUseHere = ["P", "S", "T", "Page↓", "Page↑"];
  const small = keysOf(planWith(plannedQuestion([plannedOption("a"), plannedOption("b")])));
  for (const dead of ofUseHere) {
    assert.ok(!small.includes(dead), `${dead} does nothing here.`);
  }
  const today = plannedOption("today", { isToday: true });
  const played = plannedOption("a", {
    canBePlayed: true,
    shows: [plannedShow("calm", { moment: "calm" })],
  });
  const all = keysOf(
    planWith(plannedQuestion([today, played]), plannedQuestion([plannedOption("b")], "frog")),
  );
  for (const key of ofUseHere) {
    assert.ok(all.includes(key), `${key} is missing.`);
  }
  assert.equal(new Set(all).size, all.length, "One key must not mean two things.");
});

test("A round of films or sounds alone has no key that comes closer", () => {
  const shows = [plannedShow("song", { kind: "sound", widths: [] })];
  const round = planWith(plannedQuestion([plannedOption("a", { shows })]));
  assert.ok(!keysOf(round).includes("Z"));
});

test("A round of pages alone had keys and clicks for the spots of a picture", () => {
  const shows = [plannedShow("harbor", { kind: "page", widths: [] })];
  const ofPages = keysOf(planWith(plannedQuestion([plannedOption("a", { shows })])));
  assert.ok(ofPages.includes("E"));
  for (const dead of ["Z", "Click", "Wheel"]) {
    assert.ok(!ofPages.includes(dead), `${dead} does nothing here.`);
  }
  const ofPictures = keysOf(planWith(plannedQuestion([plannedOption("a")])));
  assert.ok(ofPictures.includes("Wheel") && !ofPictures.includes("E"));
});
