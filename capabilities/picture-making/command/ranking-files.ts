import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import type { PictureRanking } from "./generated/picture-ranking.ts";
import { jsonFrom } from "./json-from.ts";
import { writeWhole } from "./whole-file.ts";

function withPaths(ranking: PictureRanking, move: (path: string) => string): PictureRanking {
  const moved = <Picture extends { file: string }>(picture: Picture): Picture => ({
    ...picture,
    file: move(picture.file),
  });
  return {
    ...ranking,
    ranked: ranking.ranked.map(moved),
    refused: ranking.refused.map(moved),
  };
}

/** One file for each round. Takes and gives full paths. */
export function openRankingFiles(folder: string, by: string) {
  const pathOf = (round: string): string => join(folder, `${round}.${by}.json`);

  return {
    read(round: string): PictureRanking | undefined {
      const path = pathOf(round);
      if (!existsSync(path)) {
        return undefined;
      }
      const ranking = jsonFrom(readFileSync(path, "utf8")) as PictureRanking | undefined;
      if (ranking?.format === "picture-ranking" && ranking.version === 2) {
        return withPaths(ranking, (file) => resolve(folder, file));
      }
      throw new Error(`${path} is no picture-ranking/2. Move it away, or choose another folder.`);
    },
    write(ranking: PictureRanking): void {
      writeWhole(
        pathOf(ranking.round),
        withPaths(ranking, (file) => relative(folder, file)),
      );
    },
    remove(round: string): void {
      rmSync(pathOf(round), { force: true });
    },
  };
}
