import { join } from "node:path";

import {
  fileAt,
  openInDefaultBrowser,
  preloadPages,
  serveLocally,
} from "@melodic-software/local-web-server";

import type { Saving } from "../../browser/ranking/messages.ts";
import { roundOfToday } from "../../node/candidates/upgrade-formats.ts";
import type { ImageRankingTally } from "../../node/generated/image-ranking-tally.ts";
import type { ImageRound } from "../../node/generated/image-round.ts";
import type { ImageRoundOne } from "../../node/generated/image-round-v1.ts";
import { openRankingTable } from "../../node/ranking/ranking-session.ts";

interface Given {
  readonly rounds: readonly (ImageRound | ImageRoundOne)[];
  readonly rankings: string;
  readonly by: string;
  readonly port: number;
  readonly openBrowser?: boolean;
}

const packages = {
  "@melodic-software/design-system": import.meta.resolve("@melodic-software/design-system"),
  "@melodic-software/localization": import.meta.resolve("@melodic-software/localization"),
};

export async function run({
  port,
  rounds,
  openBrowser = true,
  ...given
}: Given): Promise<ImageRankingTally> {
  const table = openRankingTable({ ...given, rounds: rounds.map(roundOfToday) });
  const finished = Promise.withResolvers<ImageRankingTally>();
  const folder = join(import.meta.dirname, "../../browser/ranking");
  await using server = await serveLocally({
    port,
    name: "rank-pictures",
    answers: {
      "GET /": await preloadPages({ folder, start: "index.html", packages }),
      "GET /pictures/": ({ rest }) => fileAt(table.pictureOf(rest)),
      "GET /result": table.reveal,
      "POST /visits": table.visit,
      "POST /rankings": ({ sent }) => {
        table.save(sent as Saving);
        return { isSaved: true };
      },
      "POST /finish": () => {
        finished.resolve(table.tally());
        return { isFinished: true };
      },
    },
  });
  console.error(
    `Open ${server.address} and rank. Every key is saved in ${given.rankings}, so you can stop and go on later.`,
  );
  using _opening = openInDefaultBrowser(server, console.error, openBrowser);
  return await finished.promise;
}
