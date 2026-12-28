import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { PictureCopies } from "@melodic-software/image-resizing";
import {
  fileAt,
  type LocalServer,
  pagesFrom,
  serveLocally,
} from "@melodic-software/local-web-server";

import type { Opening, Plan } from "../core/plan.ts";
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

const forTheGame = "/in-game.ts";
const namesForTheGame = "/format-names.ts";
const namesFile = fileURLToPath(
  import.meta.resolve("@melodic-software/command-runner/format-names.ts"),
);
const core = fileURLToPath(new URL(".", import.meta.resolve("../core/plan.ts")));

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
    openToAll: [forTheGame, namesForTheGame],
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
          "@melodic-software/command-runner/format-names.ts": pathToFileURL(namesFile).href,
        },
        allows: { "frame-src": origins, "connect-src": origins },
      }),
      [`GET ${namesForTheGame}`]: async () =>
        new Response(stripTypeScriptTypes(await readFile(namesFile, "utf8")), {
          headers: { "content-type": "text/javascript; charset=utf-8" },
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
