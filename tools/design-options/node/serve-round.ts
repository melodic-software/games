import { access, constants } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { PictureCopies } from "@melodic-software/image-resizing";
import {
  fileAt,
  type LocalServer,
  pageAt,
  pagesFrom,
  serveLocally,
} from "@melodic-software/local-web-server";

import { filesAddress, replacedAddress } from "../core/blind-round.ts";
import { hereAddress, inGameAddress, showsAddress } from "../core/plan.ts";
import { withTwin } from "../core/twin-host.ts";
import type { OpenedRound, ShowFile } from "./plan-round.ts";
import type { RunningGame } from "./start-game.ts";

interface Given {
  readonly round: OpenedRound;
  readonly copies: PictureCopies;
  readonly game: RunningGame | undefined;
  readonly port: number;
}

const core = fileURLToPath(new URL(".", import.meta.resolve("../core/plan.ts")));

const canBeRead = (file: string): Promise<boolean> =>
  access(file, constants.R_OK).then(
    () => true,
    () => false,
  );

export function serveRound({ round, copies, game, port }: Given): Promise<LocalServer> {
  const ofGame = game ? withTwin(game.address).map((address) => new URL(address).origin) : [];
  const pages = [...round.shows].flatMap(([address, { kind }]) =>
    kind === "page" ? [address] : [],
  );
  const ofPages = pages.flatMap((page) => withTwin(`http://127.0.0.1:${port}${page}`));

  async function fileOf(show: ShowFile | undefined, asked: URLSearchParams) {
    if (!show?.size) {
      return show?.file;
    }
    const { file, size, piece, closeUp } = show;
    const part = asked.has("close") ? (closeUp ?? piece) : piece;
    const copy = copies.copyOf({ file, size, piece: part }, Number(asked.get("width")));
    return (await copy.catch(() => undefined)) ?? (round.isBlind ? undefined : file);
  }
  async function shownBy(show: ShowFile | undefined, asked: URLSearchParams) {
    const file = await fileOf(show, asked);
    if (show && !(file && (await canBeRead(file)))) {
      round.notShown?.();
    }
    return file;
  }

  return serveLocally({
    port,
    openToAll: [inGameAddress],
    onlyInFrames: pages,
    answers: {
      "GET /": pagesFrom({
        folder: join(import.meta.dirname, "../browser"),
        start: "index.html",
        folders: { core },
        packages: {
          "@melodic-software/image-comparison": import.meta.resolve(
            "@melodic-software/image-comparison",
          ),
          "@melodic-software/design-system": import.meta.resolve("@melodic-software/design-system"),
          "@melodic-software/localization": import.meta.resolve("@melodic-software/localization"),
        },
        allows: { "frame-src": [...ofGame, ...ofPages], "connect-src": ofGame },
      }),
      [`GET ${showsAddress}`]: async ({ rest, query }) => {
        const show = round.shows.get(`${showsAddress}${rest}`);
        return show?.kind === "page"
          ? pageAt(show.file)
          : fileAt(await shownBy(show, query), { isAnonymous: round.isBlind });
      },
      [`GET ${hereAddress}`]: ({ rest }) => ({ isHere: pages.includes(`${showsAddress}${rest}`) }),
      "GET /game": () => game?.state(),
      [`GET ${replacedAddress}`]: ({ rest }) => round.replaced?.(rest),
      [`GET ${filesAddress}`]: () => round.files?.(),
      "POST /opening": () => round.open(),
      "POST /answer": ({ sent }) => round.save(sent),
    },
  });
}
