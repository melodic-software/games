import type { Page } from "playwright-core";

import type { Loop } from "./fixtures/loop.ts";
import type { Person } from "./fixtures/person.ts";
import type { Place } from "./fixtures/places.ts";

export interface Journey {
  readonly name: string;
  readonly isSameEverywhere?: true;
  go(given: {
    readonly page: Page;
    readonly person: Person;
    readonly place: Place;
    readonly run: Loop["run"];
    readonly personFile: Loop["personFile"];
  }): Promise<void>;
}
