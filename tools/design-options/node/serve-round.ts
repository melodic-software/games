import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { PictureCopies } from "@melodic-software/image-resizing";
import {
  fileAt,
  type LocalServer,
  pageAt,
  preloadPages,
  serveLocally,
} from "@melodic-software/local-web-server";

import { filesAddress, replacedAddress } from "../core/blind-round.ts";
import { hereAddress, inGameAddress, showsAddress } from "../core/plan.ts";
import { withTwin } from "../core/twin-host.ts";
import type { OpenedRound, ShowFile } from "./plan-round.ts";
import { canBeRead } from "./round-mistakes.ts";
import type { RunningGame } from "./start-game.ts";

interface Given {
  readonly round: OpenedRound;
  readonly hasPages: boolean;
  readonly copies: PictureCopies;
  readonly game: RunningGame | undefined;
  readonly port: number;
}

const core = fileURLToPath(new URL(".", import.meta.resolve("../core/plan.ts")));

const pagesIn = ({ shows }: OpenedRound): string[] =>
  [...shows].flatMap(([address, { kind }]) => (kind === "page" ? [address] : []));

/**
 * The browser learns which frames it may show before a blind round has drawn its addresses. A list of
 * them would also follow the round file, and so say which is which. So a blind round names only the
 * place of all shows, where no page can guess the address of another.
 */
export async function serveRound({
  round,
  hasPages,
  copies,
  game,
  port,
}: Given): Promise<LocalServer> {
  const ofGame = game ? withTwin(game.address).map((address) => new URL(address).origin) : [];
  const framed = round.isBlind && hasPages ? [showsAddress] : pagesIn(round);
  const ofPages = framed.flatMap((page) => withTwin(`http://127.0.0.1:${port}${page}`));
  const pages = [...framed];
  const notePages = () => pages.push(...pagesIn(round).filter((page) => !pages.includes(page)));
  notePages();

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
    if (show && !(file && canBeRead(file))) {
      round.notShown?.();
    }
    return file;
  }

  return serveLocally({
    port,
    openToAll: [inGameAddress],
    onlyInFrames: pages,
    answers: {
      "GET /": await preloadPages({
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
        const file = await shownBy(show, query);
        return file && show?.kind === "page"
          ? pageAt(file, { isAnonymous: round.isBlind })
          : fileAt(file, { isAnonymous: round.isBlind });
      },
      [`GET ${hereAddress}`]({ rest }) {
        const show = round.shows.get(`${showsAddress}${rest}`);
        const isMissing = round.isBlind && show !== undefined && !canBeRead(show.file);
        if (isMissing) {
          round.notShown?.();
        }
        return { isHere: show?.kind === "page", ...(isMissing && { isMissing }) };
      },
      "GET /game": () => game?.state(),
      [`GET ${replacedAddress}`]: ({ rest }) => round.replaced?.(rest),
      [`GET ${filesAddress}`]: () => round.files?.(),
      async "POST /opening"() {
        const opening = await round.open();
        notePages();
        return opening;
      },
      "POST /answer": ({ sent }) => round.save(sent),
    },
  });
}
