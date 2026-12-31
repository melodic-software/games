import { testOpeningThePage } from "@melodic-software/local-web-server/opening-cases.ts";

import { openPracticeRound } from "../node/fixtures/temporary-round.ts";

testOpeningThePage({
  runsInThisProcess: false,
  async start(_context, openPage) {
    const round = openPracticeRound();
    await round.start(...(openPage === false ? ["--no-open-page"] : []));
    return { said: () => round.said().split("\n"), finish: round.stop };
  },
});
