import { setTimeout } from "node:timers/promises";

import { startLocalChromium } from "@melodic-software/browser-launcher/browsers/local-chromium.ts";
import { goOnceReached } from "@melodic-software/browser-launcher/go-once-reached.ts";

import type { PersonSession, PlaceState, Places } from "#core/contracts.ts";
import type { LogEvent, Snapshot } from "#core/generated/feedback-log.ts";
import { memoryStorage } from "#core/memory-storage.ts";
import { openSettings, type SettingsPlace } from "#core/open-settings.ts";
import { openSession } from "#core/session.ts";
import type { NumberedComment } from "#core/stored.ts";

import { putToolInto, type StoredByPage } from "../../documents.ts";
import { openTypedWords } from "../../page-events.ts";
import type { Scripts } from "../../scripts.ts";
import type { SignIn } from "../../window.ts";

interface Wanted {
  readonly url: string;
  readonly seen: Partial<Pick<Snapshot["sf:snapshot"], "viewport" | "browser">>;
  readonly signIn: SignIn | undefined;
  readonly events: readonly LogEvent[];
  readonly numberedComments: readonly NumberedComment[];
}

const loadMilliseconds = 10_000;
const placeMilliseconds = 3000;
const scrollMilliseconds = 1000;
const nothingSet: SettingsPlace = {
  read: () => ({ given: {}, themes: [], mistakes: [] }),
  keep: () => undefined,
  keepTheme: () => undefined,
  dropTheme: () => undefined,
};

function giveStored({ origin, local, session }: StoredByPage): void {
  if (window === top && location.origin === origin) {
    Object.assign(localStorage, local);
    Object.assign(sessionStorage, session);
  }
}

function hearPlaces() {
  const known = new Map<string, PlaceState>();
  let news = Promise.withResolvers<void>();
  return {
    hear(places: Places): void {
      for (const [target, state] of Object.entries(places)) {
        known.set(target, state);
      }
      news.resolve();
      news = Promise.withResolvers();
    },
    async stateOf(
      target: string,
      wanted: readonly PlaceState[],
      patience: number,
    ): Promise<PlaceState> {
      let isLate = false;
      const late = setTimeout(patience, undefined, { ref: false }).then(() => {
        isLate = true;
      });
      for (;;) {
        const state = known.get(target) ?? "gone";
        if (isLate || wanted.includes(state)) {
          return state;
        }
        await Promise.race([news.promise, late]);
      }
    },
  };
}

export async function openHeadlessPage(
  scripts: Scripts,
  { url, seen, signIn, events, numberedComments }: Wanted,
  cleanUp: AsyncDisposableStack,
) {
  const browser = await startLocalChromium({}, cleanUp);
  const context = await browser.newContext({
    ...(seen.viewport && {
      viewport: { width: seen.viewport.width, height: seen.viewport.height },
      deviceScaleFactor: seen.viewport.pixelRatio,
    }),
    ...(seen.browser && {
      colorScheme: seen.browser.colorScheme,
      locale: seen.browser.language,
      reducedMotion: seen.browser.reducedMotion ? "reduce" : "no-preference",
    }),
  });
  if (signIn) {
    await context.addCookies([...signIn.cookies]);
  }
  if (signIn?.stored) {
    await context.addInitScript(giveStored, signIn.stored);
  }
  const storage = memoryStorage();
  await storage.append(events);
  for (const numbered of numberedComments) {
    await storage.giveNumber(numbered);
  }
  const closed = new AbortController();
  cleanUp.defer(() => closed.abort());
  const tab = (await openSession(storage, openSettings(nothingSet))).openTab(closed.signal);
  const places = hearPlaces();
  const person: PersonSession = {
    ...tab,
    passPlaces(told) {
      places.hear(told);
      tab.passPlaces(told);
    },
  };
  const page = await context.newPage();
  const { thingsAt, picture } = await putToolInto(page, scripts, {
    person,
    typed: openTypedWords(),
    used: () => undefined,
    shown: () => undefined,
  });
  await goOnceReached(page, url, { patience: AbortSignal.timeout(loadMilliseconds) });
  return {
    picture,
    thingsAt: (all: Parameters<typeof thingsAt>[0], frame: string | undefined) =>
      thingsAt(all, { frame, patience: placeMilliseconds }),
    async goTo(target: string): Promise<PlaceState> {
      const first = await places.stateOf(target, ["shown", "hidden"], placeMilliseconds);
      if (first === "gone") {
        return first;
      }
      person.pass({ type: "go-to", target, withoutFlash: true });
      return places.stateOf(target, [first === "unsure" ? "unsure" : "shown"], scrollMilliseconds);
    },
  };
}
