import assert from "node:assert/strict";

import type { Journey } from "#node/journey.ts";

export const presenceJourney: Journey = {
  name: "the person sees whether an agent listens",
  async go({ person, run }) {
    await person.sees("No agent yet");
    const first = run(["listen"]);
    await person.sees("Agent listens");
    const second = run(["listen", "--for", "1"]);
    assert.match((await first).answer.note, /taken over/);
    await second;
    await person.sees("Last heard");
  },
};
