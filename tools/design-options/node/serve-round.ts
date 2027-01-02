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

import { hereAddress, inGameAddress, type Opening, type Plan, showsAddress } from "../core/plan.ts";
import { withTwin } from "../core/twin-host.ts";
import type { Answers } from "./answer-files.ts";
import type { ShowFile } from "./plan-round.ts";
import type { RunningGame } from "./start-game.ts";

interface Given {
  readonly plan: Plan;
  readonly shows: ReadonlyMap<string, ShowFile>;
  readonly answers: Answers;
  readonly copies: PictureCopies;
  readonly game: RunningGame | undefined;
  readonly port: number;
}

const core = fileURLToPath(new URL(".", import.meta.resolve("../core/plan.ts")));

export async function serveRound(given: Given): Promise<LocalServer> {
  const { plan, shows, answers, copies, game, port } = given;
  const itsPlan: Plan =
    plan.game && game ? { ...plan, game: { ...plan.game, address: game.address } } : plan;
  const ofGame = game ? withTwin(game.address).map((address) => new URL(address).origin) : [];
  const pages = [...shows].flatMap(([address, { kind }]) => (kind === "page" ? [address] : []));
  const ofPages = pages.flatMap((page) => withTwin(`http://127.0.0.1:${port}${page}`));

  async function fileOf(show: ShowFile | undefined, asked: URLSearchParams) {
    if (!show?.size) {
      return show?.file;
    }
    const { file, size, piece, closeUp } = show;
    const part = asked.has("close") ? (closeUp ?? piece) : piece;
    return (await copies.copyOf({ file, size, piece: part }, Number(asked.get("width")))) ?? file;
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
        const show = shows.get(`${showsAddress}${rest}`);
        return show?.kind === "page" ? pageAt(show.file) : fileAt(await fileOf(show, query));
      },
      [`GET ${hereAddress}`]: ({ rest }) => ({ isHere: pages.includes(`${showsAddress}${rest}`) }),
      "GET /game": () => game?.state(),
      "POST /opening": async (): Promise<Opening> => ({ ...(await answers.open()), plan: itsPlan }),
      "POST /answer": async ({ sent }) => {
        await answers.save(sent);
        return { isSaved: true };
      },
    },
  });
}
