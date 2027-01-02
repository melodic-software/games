import { testOpeningThePage } from "@melodic-software/local-web-server/opening-cases.ts";

import { openPracticeRound } from "../node/fixtures/temporary-round.ts";

testOpeningThePage({
  runsInThisProcess: false,
  async start(_context, openBrowser) {
    const round = openPracticeRound();
    const asked = openBrowser ? "--open-browser" : "--no-open-browser";
    await round.start(...(openBrowser === undefined ? [] : [asked]));
    return { said: () => round.said().split("\n"), finish: round.stop };
  },
});
