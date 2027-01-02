import assert from "node:assert/strict";
import { test } from "node:test";

import { findMissedLimits, measureFrames, measurePeak } from "./video-limits.ts";

test("the longest gap counts the last frame, and frames may come in any order", () => {
  assert.deepEqual(measureFrames([0, 0.2, 0.1], 1), {
    seconds: 1,
    framesPerSecond: 3,
    longestGapMilliseconds: 800,
  });
});

test("sound begins above -60 dBFS", () => {
  assert.deepEqual(measurePeak(0), { peakDecibels: null, hasSound: false });
  assert.deepEqual(measurePeak(0.0009), { peakDecibels: -60.9, hasSound: false });
  assert.deepEqual(measurePeak(0.5), { peakDecibels: -6, hasSound: true });
});

test("each limit that is missed is named, and one that is not set is not", () => {
  const video = {
    width: 1280,
    height: 720,
    seconds: 2,
    framesPerSecond: 12.5,
    longestGapMilliseconds: 300,
    ...measurePeak(0),
  };
  const asked = { width: 1920, height: 1080, seconds: 5, needSound: false };
  assert.deepEqual(findMissedLimits(video, asked), [
    "1280x720, not 1920x1080",
    "2 seconds long, not 5",
  ]);
  const reached = { width: 1280, height: 720, seconds: 2 };
  assert.deepEqual(
    findMissedLimits(video, { ...reached, minFps: 30, maxGap: 100, needSound: true }),
    ["12.5 frames per second, not 30", "300 milliseconds between two frames, not 100", "No sound"],
  );
  assert.deepEqual(
    findMissedLimits(video, { ...reached, minFps: 12, maxGap: 300, needSound: false }),
    [],
  );
});
