import { join } from "node:path";

import { fileAt, pagesFrom, serveLocally } from "@melodic-software/local-server";

import type { PictureRound } from "./generated/picture-round.ts";
import type { PictureRoundOne } from "./generated/picture-round-1.ts";
import type { PictureTally } from "./generated/picture-tally.ts";
import { roundOfToday } from "./older-files.ts";
import type { Saving } from "./rank-page/messages.ts";
import { openRankingTable } from "./ranking-table.ts";

interface Given {
  readonly rounds: readonly (PictureRound | PictureRoundOne)[];
  readonly rankings: string;
  readonly by: string;
  readonly port: number;
}

const packages = {
  "@melodic-software/screen-parts": import.meta.resolve("@melodic-software/screen-parts"),
  "@melodic-software/words": import.meta.resolve("@melodic-software/words"),
};

export async function run({ port, rounds, ...given }: Given): Promise<PictureTally> {
  const table = openRankingTable({ ...given, rounds: rounds.map(roundOfToday) });
  const finished = Promise.withResolvers<PictureTally>();
  const folder = join(import.meta.dirname, "rank-page");
  await using server = await serveLocally({
    port,
    answers: {
      "GET /": pagesFrom({ folder, start: "rank.html", packages }),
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
  return await finished.promise;
}
