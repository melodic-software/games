import { suite, test } from "node:test";

import { whyNoChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";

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
import { type Place, places } from "./fixtures/places.ts";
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
const inBrowser = { skip: whyNoChromium(), timeout: 30_000 };

/** Each place has a test file of its own, so that CI can spread them over its machines. */
export function goAllJourneys(place: Place): void {
  const here = journeys.filter(({ isSameEverywhere }) => place === places[0] || !isSameEverywhere);
  suite(place.name, { concurrency: 2 }, () => {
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
