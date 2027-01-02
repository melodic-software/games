import assert from "node:assert/strict";
import { test } from "node:test";

import { testOpeningThePage } from "@melodic-software/local-web-server/opening-cases.ts";

import { openPracticeRound } from "../node/fixtures/temporary-round.ts";
import schema from "../schemas/design-round.schema.json" with { type: "json" };
import contract from "./open-design-round.tool.json" with { type: "json" };

testOpeningThePage({
  runsInThisProcess: false,
  async start(_context, openBrowser) {
    const round = openPracticeRound();
    await round.start(...(openBrowser === false ? ["--no-open-browser"] : []));
    return { said: () => round.said().split("\n"), finish: round.stop };
  },
});

test("An agent that needs a blind comparison or web pages was led to another command.", () => {
  const { summary } = contract;
  for (const shown of ["pictures", "films", "sounds", "web pages", "game looks"]) {
    assert.ok(summary.includes(shown), shown);
  }
  assert.match(summary, /without knowing which is which/);
  assert.ok(summary.length <= 120, `${summary.length} letters are more than other commands need.`);
});

test("Nobody warned that the words before the first question can give an option away.", () => {
  assert.match(schema.properties.isBlind.description, /out of purpose, before and more/);
});
