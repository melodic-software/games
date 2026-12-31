import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

import { testOpeningThePage } from "@melodic-software/local-web-server/opening-cases.ts";

import { coloredRound } from "../../node/fixtures/colored-rounds.ts";
import { run } from "./rank-pictures.ts";

const pair = coloredRound("copper-meadow-1", { ink: "teal", chalk: "peru" });
const home = mkdtempSync(join(tmpdir(), "rank-opening-"));
after(() => rmSync(home, { recursive: true, force: true }));

testOpeningThePage({
  runsInThisProcess: true,
  start(context, openPage) {
    const said: string[] = [];
    context.mock.method(console, "error", (words: string) => said.push(words));
    const ending = run({
      ...{ rounds: [pair], rankings: mkdtempSync(join(home, "rankings-")), by: "test", port: 0 },
      ...(openPage !== undefined && { openPage }),
    });
    const finish = async (): Promise<void> => {
      const address = /http:\S+/.exec(said[0] ?? "")?.[0] ?? "";
      const headers = { "content-type": "application/json", origin: new URL(address).origin };
      const sent = { method: "POST", headers, body: "{}" };
      assert.equal((await fetch(new URL("finish", address), sent)).status, 200);
      await ending;
    };
    return { said: () => said, finish };
  },
});
