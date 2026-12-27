import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { fileAt, type LocalServer, pagesFrom, serveLocally } from "@melodic-software/local-server";
import type { PictureCopies } from "@melodic-software/picture-copies";

import type { RunningGame } from "./game-server.ts";
import type { Answers } from "./keep-answers.ts";
import type { Opening, Plan } from "./page/round/plan.ts";
import type { ShowFile } from "./plan-round.ts";

interface Given {
  readonly plan: Plan;
  readonly shows: readonly ShowFile[];
  readonly answers: Answers;
  readonly copies: PictureCopies;
  readonly game: RunningGame | undefined;
  readonly port: number;
}

const forTheGame = "/in-game.ts";
const core = fileURLToPath(new URL(".", import.meta.resolve("./page/round/plan.ts")));

function originsOf({ address }: RunningGame): readonly string[] {
  const { port } = new URL(address);
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
}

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
  const origins = game ? originsOf(game) : [];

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
    openToAll: [forTheGame],
    answers: {
      "GET /": pagesFrom({
        folder: join(import.meta.dirname, "page"),
        start: "choose-look.html",
        folders: { core },
        packages: {
          "@melodic-software/picture-table": import.meta.resolve("@melodic-software/picture-table"),
          "@melodic-software/screen-parts": import.meta.resolve("@melodic-software/screen-parts"),
          "@melodic-software/words": import.meta.resolve("@melodic-software/words"),
        },
        allows: { "frame-src": origins, "connect-src": origins },
      }),
      "GET /shows/": async ({ rest, query }) => fileAt(await fileOf(shows[Number(rest)], query)),
      "GET /game": () => game?.state(),
      "POST /opening": async (): Promise<Opening> => ({
        ...(await answers.open()),
        plan: itsPlan,
      }),
      "POST /answer": async ({ sent }) => {
        await answers.save(sent);
        return { isSaved: true };
      },
    },
  });
}
