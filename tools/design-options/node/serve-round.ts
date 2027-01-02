import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { PictureCopies } from "@melodic-software/image-resizing";
import {
  fileAt,
  type LocalServer,
  preloadPages,
  serveLocally,
} from "@melodic-software/local-web-server";
import { inPageScript } from "@melodic-software/screen-feedback/in-page-script.ts";

import { inGameAddress, type Opening, type Plan, spotsAddress } from "../core/plan.ts";
import type { Answers } from "./answer-files.ts";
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

const core = fileURLToPath(new URL(".", import.meta.resolve("../core/plan.ts")));

function originsOf({ address }: RunningGame): readonly string[] {
  const { port } = new URL(address);
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
}

export async function serveRound({
  plan,
  shows,
  answers,
  copies,
  game,
  port,
}: Given): Promise<LocalServer> {
  const itsPlan: Plan =
    plan.game && game ? { ...plan, game: { ...plan.game, address: game.address } } : plan;
  const origins = game ? originsOf(game) : [];

  let script: Promise<string> | undefined;
  async function scriptOfSpots(): Promise<Response> {
    script ??= inPageScript();
    return new Response(await script, { headers: { "content-type": "text/javascript" } });
  }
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
        allows: { "frame-src": origins, "connect-src": origins },
      }),
      "GET /shows/": async ({ rest, query }) => fileAt(await fileOf(shows[Number(rest)], query)),
      [`GET ${spotsAddress}`]: scriptOfSpots,
      "GET /game": () => game?.state(),
      "POST /opening": async (): Promise<Opening> => ({ ...(await answers.open()), plan: itsPlan }),
      "POST /answer": async ({ sent }) => {
        await answers.save(sent);
        return { isSaved: true };
      },
    },
  });
}
