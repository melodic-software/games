import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { fileAt, pagesFrom, serveLocally } from "@melodic-software/local-server";

import type { PictureRecord } from "./generated/picture-record.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import type { PictureRoundOne } from "./generated/picture-round-1.ts";
import { roundOfToday } from "./older-files.ts";
import type { Judgment, Opening } from "./pick-page/messages.ts";
import { openPickingTable } from "./picking-table.ts";

export type { LensesFor } from "./pick-page/lenses-for.ts";

/** A module for the page, with more ways to look at a kind of picture. It exports `lensesFor`, a LensesFor. */
export interface OwnLenses {
  /** As import.meta.resolve() gives it. The page can ask for every file in the folder of the module. */
  readonly module: string;
  /** Each name that the module imports besides those of the page, and the file behind it. */
  readonly packages?: Readonly<Record<string, string>>;
}
interface Wanted {
  readonly rounds: readonly (PictureRound | PictureRoundOne)[];
  readonly picks: string;
  readonly by: string;
  readonly port: number;
  readonly lenses?: OwnLenses;
}

const packages = {
  "@melodic-software/picture-table": import.meta.resolve("@melodic-software/picture-table"),
  "@melodic-software/screen-parts": import.meta.resolve("@melodic-software/screen-parts"),
  "@melodic-software/words": import.meta.resolve("@melodic-software/words"),
};

/** Opens a page where a person judges pictures without knowing who made them, and ends when that is finished. */
export async function askForPicks({
  port,
  rounds,
  lenses,
  ...given
}: Wanted): Promise<PictureRecord> {
  const table = openPickingTable({ ...given, rounds: rounds.map(roundOfToday) });
  const finished = Promise.withResolvers<PictureRecord>();
  const start = "choose.html";
  const module = lenses && fileURLToPath(lenses.module);
  const pages = pagesFrom({
    folder: join(import.meta.dirname, "pick-page"),
    start,
    packages: { ...packages, ...lenses?.packages },
  });
  await using server = await serveLocally({
    port,
    answers: {
      "GET /": pages,
      ...(module && {
        "GET /lenses/": pagesFrom({ folder: dirname(module), start: basename(module) }),
      }),
      "GET /pictures/": ({ rest }) => fileAt(table.pictureOf(rest)),
      "GET /rounds": (): Opening => ({
        rounds: table.show(),
        lenses: module && `/lenses/${basename(module)}`,
      }),
      "GET /result": table.reveal,
      "POST /picks/": ({ rest, sent }) => {
        table.save(rest, sent as Judgment);
        return { isSaved: true };
      },
      "POST /finish": () => {
        finished.resolve(table.record());
        return { isFinished: true };
      },
    },
  });
  console.error(
    `Open ${server.address} and pick. Every round is saved in ${given.picks} once it is judged, so you can stop and go on later.`,
  );
  return await finished.promise;
}
