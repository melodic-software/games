import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { fileAt, openForPerson, pagesFrom, serveLocally } from "@melodic-software/local-web-server";

import type { Judgment, Opening } from "../../browser/review/messages.ts";
import { roundOfToday } from "../candidates/upgrade-formats.ts";
import type { ImagePickTally } from "../generated/image-pick-tally.ts";
import type { ImageRound } from "../generated/image-round.ts";
import type { ImageRoundOne } from "../generated/image-round-v1.ts";
import { openPickingTable } from "./pick-session.ts";

export type { LensesFor } from "../../browser/review/lenses.ts";

/** A module for the page, with more ways to look at a kind of picture. It exports `lensesFor`, a LensesFor. */
export interface OwnLenses {
  /** As import.meta.resolve() gives it. The page can ask for every file in the folder of the module. */
  readonly module: string;
  /** Each name that the module imports besides those of the page, and the file behind it. */
  readonly packages?: Readonly<Record<string, string>>;
}
interface Wanted {
  readonly rounds: readonly (ImageRound | ImageRoundOne)[];
  readonly picks: string;
  readonly by: string;
  readonly port: number;
  readonly lenses?: OwnLenses;
  /** False leaves the browser alone. */
  readonly openPage?: boolean;
}

const packages = {
  "@melodic-software/image-comparison": import.meta.resolve("@melodic-software/image-comparison"),
  "@melodic-software/design-system": import.meta.resolve("@melodic-software/design-system"),
  "@melodic-software/localization": import.meta.resolve("@melodic-software/localization"),
};

/** Opens a page where a person judges pictures without knowing who made them, and ends when that is finished. */
export async function askForPicks({
  port,
  rounds,
  lenses,
  openPage = true,
  ...given
}: Wanted): Promise<ImagePickTally> {
  const table = openPickingTable({ ...given, rounds: rounds.map(roundOfToday) });
  const finished = Promise.withResolvers<ImagePickTally>();
  const start = "index.html";
  const module = lenses && fileURLToPath(lenses.module);
  const pages = pagesFrom({
    folder: join(import.meta.dirname, "../../browser/review"),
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
        finished.resolve(table.pickTally());
        return { isFinished: true };
      },
    },
  });
  console.error(
    `Open ${server.address} and pick. Every round is saved in ${given.picks} once it is judged, so you can stop and go on later.`,
  );
  if (openPage && (await openForPerson(server)) === "failed") {
    console.error("The page did not open by itself, so open it by hand.");
  }
  return await finished.promise;
}
