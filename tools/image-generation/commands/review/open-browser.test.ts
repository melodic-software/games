import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

import {
  reachableIn,
  testOpeningThePage,
} from "@melodic-software/local-web-server/opening-cases.ts";

import { coloredRound } from "../../node/fixtures/colored-rounds.ts";
import { askForPicks } from "../../node/review/ask-for-picks.ts";

const pair = coloredRound("copper-meadow-1", { ink: "teal", chalk: "peru" });
const home = mkdtempSync(join(tmpdir(), "pick-pictures-"));
after(() => rmSync(home, { recursive: true, force: true }));

testOpeningThePage({
  runsInThisProcess: true,
  start(context, openBrowser) {
    const said: string[] = [];
    context.mock.method(console, "error", (words: string) => said.push(words));
    const ending = askForPicks({
      ...{ rounds: [pair], picks: mkdtempSync(join(home, "picks-")), by: "test", port: 0 },
      ...(openBrowser !== undefined && { openBrowser }),
    });
    const finish = async (): Promise<void> => {
      const address = reachableIn(said);
      const round = await fetch(new URL("rounds", address));
      const { rounds } = (await round.json()) as { rounds: { pictures: { mark: string }[] }[] };
      const pictures = rounds[0]?.pictures.map(({ mark }, index) => ({
        ...{ mark, note: "" },
        verdict: index === 0 ? "best" : "rejected",
      }));
      const headers = { "content-type": "application/json", origin: address.origin };
      for (const [path, body] of [
        [`picks/${pair.name}`, { pictures, remark: "" }],
        ["finish", {}],
      ] as const) {
        const sent = { method: "POST", headers, body: JSON.stringify(body) };
        assert.equal((await fetch(new URL(path, address), sent)).status, 200);
      }
      await ending;
    };
    return { said: () => said, finish };
  },
});
