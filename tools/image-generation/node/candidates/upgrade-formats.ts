import { withTodaysNames } from "@melodic-software/command-runtime/format-names.ts";

import type { ImageRanking } from "../generated/image-ranking.ts";
import type { ImageRankingOne } from "../generated/image-ranking-v1.ts";
import type { ImageRound } from "../generated/image-round.ts";
import type { ImageRoundOne } from "../generated/image-round-v1.ts";

type OldPicture = ImageRoundOne["pictures"][number];

const roundVersion: ImageRound["version"] = 2;
const rankingVersion: ImageRanking["version"] = 2;
const notesOnTerms = /^licen[cs]eNotes$/;

function pictureOfToday({ sha256: _mark, ...old }: OldPicture): ImageRound["pictures"][number] {
  const { maker, file, source, width, height, origin, seconds } = old;
  const [, terms = "Not written down"] =
    Object.entries(old).find(([name]) => notesOnTerms.test(name)) ?? [];
  return {
    ...{ maker, file, width, height, origin, seconds, terms: String(terms) },
    ...(source !== undefined && { source }),
  };
}

/** A round as rounds are written today. Its scene, and the marks of its files, stay in the older file. */
export function roundOfToday(kept: ImageRound | ImageRoundOne): ImageRound {
  const round = withTodaysNames(kept);
  if (round.version === roundVersion) {
    return round;
  }
  const { format, name, brief, combines, sent, references, pictures, missing } = round;
  return {
    ...{ format, version: roundVersion, name, brief, missing },
    ...(combines && { combines: { round: combines, words: sent } }),
    ...(references && { references: references.map(({ file }) => file) }),
    pictures: pictures.map(pictureOfToday),
  };
}

/** A ranking as rankings are written today. The older ones called the kind of picture its style. */
export function rankingOfToday(kept: ImageRanking | ImageRankingOne): ImageRanking {
  const ranking = withTodaysNames(kept);
  if (ranking.version === rankingVersion) {
    return ranking;
  }
  const { style, ...same } = ranking;
  return { ...same, version: rankingVersion, kind: style };
}
