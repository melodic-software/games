import { suite, test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { arrowJourney } from "../browser/slices/arrow/arrow.journey.ts";
import { penJourney } from "../browser/slices/pen/pen.journey.ts";
import { pointJourney } from "../browser/slices/point/point.journey.ts";
import { presenceJourney } from "../browser/slices/presence/presence.journey.ts";
import { sendJourney } from "../browser/slices/send/send.journey.ts";
import { settingsJourney } from "../browser/slices/settings/settings.journey.ts";
import { threadJourney } from "../browser/slices/thread/thread.journey.ts";
import { writeJourney } from "../browser/slices/write/write.journey.ts";
import { openLoop, openWholeLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { places } from "./fixtures/places.ts";
import { safetyJourney } from "./safety.journey.ts";

const journeys = [
  pointJourney,
  arrowJourney,
  penJourney,
  writeJourney,
  sendJourney,
  threadJourney,
  presenceJourney,
  settingsJourney,
  safetyJourney,
];
const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};

// Why: a journey mostly waits, for a program that starts or for a page, so the places go side by side.
suite("in every place", { concurrency: places.length }, () => {
  for (const [index, place] of places.entries()) {
    // Why: with a program of its own a journey takes much longer, and that program is the same in each place.
    const isWhole = index === 0;
    suite(place.name, () => {
      for (const { name, go } of journeys) {
        test(name, inBrowser, async () => {
          await using cleanUp = new AsyncDisposableStack();
          const { open, run, personFile } = await (isWhole ? openWholeLoop : openLoop)(cleanUp);
          const page = await open(place.path);
          await go({ page, person: await personAt(page), place, run, personFile });
        });
      }
    });
  }
});
