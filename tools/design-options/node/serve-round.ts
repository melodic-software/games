import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { PictureCopies } from "@melodic-software/image-resizing";
import {
  fileAt,
  type LocalServer,
  pagesFrom,
  serveLocally,
} from "@melodic-software/local-web-server";

import { inGameAddress, type Opening, type Plan, showsAddress } from "../core/plan.ts";
import { withTwin } from "../core/twin-host.ts";
import type { Answers } from "./answer-files.ts";
import { framedPage } from "./framed-page.ts";
import type { ShowFile } from "./plan-round.ts";
import type { RunningGame } from "./start-game.ts";

interface Given {
  readonly plan: Plan;
  readonly shows: readonly ShowFile[];
  readonly answers: Answers;
  readonly copies: PictureCopies;
  readonly game: RunningGame | undefined;
  readonly port: number;
}

const asPage = { "content-type": "text/html; charset=utf-8" };
const core = fileURLToPath(new URL(".", import.meta.resolve("../core/plan.ts")));

export function serveRound({
  plan,
  shows,
  answers,
  copies,
  game,
  port,
}: Given): Promise<LocalServer> {
  const itsPlan: Plan =
    plan.game && game ? { ...plan, game: { ...plan.game, address: game.address } } : plan;
  const ofGame = game ? withTwin(game.address).map((address) => new URL(address).origin) : [];
  const pages = shows.flatMap(({ kind }, number) =>
    kind === "page" ? [`${showsAddress}${number}`] : [],
  );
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
        const show = shows[Number(rest)];
        return show?.kind === "page"
          ? new Response(framedPage(await readFile(show.file, "utf8")), { headers: asPage })
          : fileAt(await fileOf(show, query));
      },
      "GET /game": () => game?.state(),
      "POST /opening": async (): Promise<Opening> => ({ ...(await answers.open()), plan: itsPlan }),
      "POST /answer": async ({ sent }) => {
        await answers.save(sent);
        return { isSaved: true };
      },
    },
  });
}
