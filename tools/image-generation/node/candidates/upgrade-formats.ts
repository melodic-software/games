import { withTodaysNames } from "@melodic-software/command-runtime/format-names.ts";

import type { ImagePick } from "../generated/image-pick.ts";
import type { ImagePickOne } from "../generated/image-pick-v1.ts";
import type { ImageRanking } from "../generated/image-ranking.ts";
import type { ImageRankingOne } from "../generated/image-ranking-v1.ts";
import type { ImageRankingTwo } from "../generated/image-ranking-v2.ts";
import type { ImageRound } from "../generated/image-round.ts";
import type { ImageRoundOne } from "../generated/image-round-v1.ts";
import type { ImageRoundTwo } from "../generated/image-round-v2.ts";

export type AnyRound = ImageRound | ImageRoundTwo | ImageRoundOne;
export type AnyRanking = ImageRanking | ImageRankingTwo | ImageRankingOne;
export type AnyPick = ImagePick | ImagePickOne;

type OldPicture = ImageRoundOne["pictures"][number];

const notesOnTerms = /^licen[cs]eNotes$/;

const withGenerator = <Old extends { readonly maker: string }>({ maker, ...same }: Old) => ({
  generator: maker,
  ...same,
});

function pictureOfTwo({ sha256: _mark, ...old }: OldPicture): ImageRoundTwo["pictures"][number] {
  const { maker, file, source, width, height, origin, seconds } = old;
  const [, terms = "Not written down"] =
    Object.entries(old).find(([name]) => notesOnTerms.test(name)) ?? [];
  return {
    ...{ maker, file, width, height, origin, seconds, terms: String(terms) },
    ...(source !== undefined && { source }),
  };
}

function roundTwoOf(round: ImageRoundOne): ImageRoundTwo {
  const { format, name, brief, combines, sent, references, pictures, missing } = round;
  return {
    ...{ format, version: 2, name, brief, missing },
    ...(combines && { combines: { round: combines, words: sent } }),
    ...(references && { references: references.map(({ file }) => file) }),
    pictures: pictures.map(pictureOfTwo),
  };
}

/** A round as rounds are written today. Its scene, and the marks of its files, stay in the older file. */
export function roundOfToday(kept: AnyRound): ImageRound {
  const round = withTodaysNames(kept);
  if (round.version === 3) {
    return round;
  }
  const { pictures, missing, ...same } = round.version === 1 ? roundTwoOf(round) : round;
  return {
    ...same,
    version: 3,
    pictures: pictures.map(withGenerator),
    missing: missing.map(withGenerator),
  };
}

function rankingTwoOf({ style, ...same }: ImageRankingOne): ImageRankingTwo {
  return { ...same, version: 2, kind: style };
}

/** A ranking as rankings are written today. */
export function rankingOfToday(kept: AnyRanking): ImageRanking {
  const ranking = withTodaysNames(kept);
  if (ranking.version === 3) {
    return ranking;
  }
  const { ranked, refused, ...same } = ranking.version === 1 ? rankingTwoOf(ranking) : ranking;
  return {
    ...same,
    version: 3,
    ranked: ranked.map(withGenerator),
    rejected: refused.map(withGenerator),
  };
}

/** A pick as picks are written today. */
export function pickOfToday(kept: AnyPick): ImagePick {
  const pick = withTodaysNames(kept);
  if (pick.version === 2) {
    return pick;
  }
  const { picked, disliked, ...same } = pick;
  return {
    ...same,
    version: 2,
    picked: picked.map(withGenerator),
    ...(disliked && { disliked: disliked.map(withGenerator) }),
  };
}
