import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { PictureCopies } from "@melodic-software/image-resizing";
import {
  fileAt,
  type LocalServer,
  pagesFrom,
  serveLocally,
} from "@melodic-software/local-web-server";

import { inGameAddress } from "../core/plan.ts";
import type { OpenedRound, ShowFile } from "./plan-round.ts";
import type { RunningGame } from "./start-game.ts";

interface Given {
  readonly round: OpenedRound;
  readonly copies: PictureCopies;
  readonly game: RunningGame | undefined;
  readonly port: number;
}

const core = fileURLToPath(new URL(".", import.meta.resolve("../core/plan.ts")));

function originsOf({ address }: RunningGame): readonly string[] {
  const { port } = new URL(address);
  return [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
}

export function serveRound({ round, copies, game, port }: Given): Promise<LocalServer> {
  const origins = game ? originsOf(game) : [];

  async function fileOf(show: ShowFile | undefined, asked: URLSearchParams) {
    if (!show?.size) {
      return show?.file;
    }
    const { file, size, piece, closeUp } = show;
    const part = asked.has("close") ? (closeUp ?? piece) : piece;
    const copy = copies.copyOf({ file, size, piece: part }, Number(asked.get("width")));
    return (await copy.catch(() => undefined)) ?? file;
  }

  return serveLocally({
    port,
    openToAll: [inGameAddress],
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
        allows: { "frame-src": origins, "connect-src": origins },
      }),
      "GET /shows/": async ({ rest, query }) =>
        fileAt(await fileOf(await round.showAt(rest), query), { isAnonymous: round.isBlind }),
      "GET /game": () => game?.state(),
      "GET /newer/": ({ rest }) => round.newer?.(Number(rest)),
      "GET /files/": ({ rest }) => round.files?.(rest),
      "POST /opening": () => round.open(),
      "POST /answer": ({ sent }) => round.save(sent),
    },
  });
}
