import type { Page } from "playwright-core";

import type { Loop } from "./fixtures/loop.ts";
import type { Person } from "./fixtures/person.ts";
import type { Place } from "./fixtures/places.ts";

/** What a person and an agent do with one slice. It has to hold in every place. */
export interface Journey {
  readonly name: string;
  /** It is about the panel and the agent, not about how a mark gets there, so one place shows it. */
  readonly isSameEverywhere?: true;
  go(given: {
    readonly page: Page;
    readonly person: Person;
    readonly place: Place;
    readonly run: Loop["run"];
    readonly personFile: Loop["personFile"];
  }): Promise<void>;
}
