import { suite, test } from "node:test";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

import { changeSentJourney } from "../browser/desk/change-sent.journey.ts";
import { arrowJourney } from "../browser/slices/arrow/arrow.journey.ts";
import { historyJourney } from "../browser/slices/history/history.journey.ts";
import { marksJourney } from "../browser/slices/marks/marks.journey.ts";
import { penJourney } from "../browser/slices/pen/pen.journey.ts";
import { pointJourney } from "../browser/slices/point/point.journey.ts";
import { presenceJourney } from "../browser/slices/presence/presence.journey.ts";
import { sendJourney } from "../browser/slices/send/send.journey.ts";
import { settingsJourney } from "../browser/slices/settings/settings.journey.ts";
import { shapesJourney } from "../browser/slices/shapes/shapes.journey.ts";
import { themesJourney } from "../browser/slices/themes/themes.journey.ts";
import { threadJourney } from "../browser/slices/thread/thread.journey.ts";
import { versionJourney } from "../browser/slices/version/version.journey.ts";
import { writeJourney } from "../browser/slices/whole-page/whole-page.journey.ts";
import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { places } from "./fixtures/places.ts";
import { safetyJourney } from "./safety.journey.ts";

const journeys = [
  pointJourney,
  arrowJourney,
  shapesJourney,
  penJourney,
  writeJourney,
  sendJourney,
  threadJourney,
  presenceJourney,
  settingsJourney,
  themesJourney,
  changeSentJourney,
  marksJourney,
  versionJourney,
  historyJourney,
  safetyJourney,
];
const inBrowser = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
  timeout: 30_000,
};

suite("in every place", { concurrency: places.length }, () => {
  for (const [index, place] of places.entries()) {
    const here = journeys.filter(({ isSameEverywhere }) => index === 0 || !isSameEverywhere);
    suite(place.name, { concurrency: 1 }, () => {
      for (const { name, go } of here) {
        test(name, inBrowser, async () => {
          await using cleanUp = new AsyncDisposableStack();
          const { open, run, personFile } = await openLoop(cleanUp);
          const page = await open(place.path);
          await go({ page, person: await personAt(page), place, run, personFile });
        });
      }
    });
  }
});
