import type { PictureRanking } from "./generated/picture-ranking.ts";
import type { PictureRankingOne } from "./generated/picture-ranking-1.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import type { PictureRoundOne } from "./generated/picture-round-1.ts";

type OldPicture = PictureRoundOne["pictures"][number];

const notesOnTerms = /^licen[cs]eNotes$/;

function pictureOfToday({ sha256: _mark, ...old }: OldPicture): PictureRound["pictures"][number] {
  const { maker, file, source, width, height, origin, seconds } = old;
  const [, terms = "Not written down"] =
    Object.entries(old).find(([name]) => notesOnTerms.test(name)) ?? [];
  return {
    ...{ maker, file, width, height, origin, seconds, terms: String(terms) },
    ...(source !== undefined && { source }),
  };
}

/** A round as rounds are written today. Its scene, and the marks of its files, stay in the older file. */
export function roundOfToday(round: PictureRound | PictureRoundOne): PictureRound {
  if (round.version === 2) {
    return round;
  }
  const { format, name, brief, combines, sent, references, pictures, missing } = round;
  return {
    ...{ format, version: 2, name, brief, missing },
    ...(combines && { combines: { round: combines, words: sent } }),
    ...(references && { references: references.map(({ file }) => file) }),
    pictures: pictures.map(pictureOfToday),
  };
}

/** A ranking as rankings are written today. The older ones called the kind of picture its style. */
export function rankingOfToday(ranking: PictureRanking | PictureRankingOne): PictureRanking {
  if (ranking.version === 2) {
    return ranking;
  }
  const { style, ...same } = ranking;
  return { ...same, version: 2, kind: style };
}
