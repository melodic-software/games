import type { ImageRanking } from "../generated/image-ranking.ts";
import type { ImageRankingTally } from "../generated/image-ranking-tally.ts";

type Score = ImageRankingTally["generators"][number];

function scoreOf(scores: Map<string, Score>, generator: string): Score {
  const score = scores.get(generator) ?? {
    generator,
    shown: 0,
    alone: 0,
    places: [],
    rejected: 0,
    favorites: 0,
  };
  scores.set(generator, score);
  return score;
}

function addPlace(score: Score, place: number): void {
  while (score.places.length <= place) {
    score.places.push(0);
  }
  score.places[place] = (score.places[place] ?? 0) + 1;
}

function addRanking(scores: Map<string, Score>, { ranked, rejected }: ImageRanking): void {
  const generators = new Set([...ranked, ...rejected].map(({ generator }) => generator));
  for (const [place, { generator, favorite }] of ranked.entries()) {
    const score = scoreOf(scores, generator);
    score.shown += 1;
    score.favorites += favorite ? 1 : 0;
    if (generators.size > 1) {
      addPlace(score, place);
    } else {
      score.alone += 1;
    }
  }
  for (const { generator } of rejected) {
    const score = scoreOf(scores, generator);
    score.shown += 1;
    score.rejected += 1;
  }
}

function compareScores(a: Score, b: Score): number {
  const places = Math.max(a.places.length, b.places.length);
  for (let place = 0; place < places; place += 1) {
    const difference = (b.places[place] ?? 0) - (a.places[place] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return a.rejected - b.rejected || a.generator.localeCompare(b.generator);
}

function scoresFrom(rankings: readonly ImageRanking[]): Score[] {
  const scores = new Map<string, Score>();
  for (const ranking of rankings) {
    addRanking(scores, ranking);
  }
  return [...scores.values()].sort(compareScores);
}

const sumOf = (scores: readonly Score[], part: "shown" | "rejected" | "favorites"): number =>
  scores.reduce((sum, score) => sum + score[part], 0);

/** Adds up what one person ranked, and only rankings that are done. */
export function tallyOf(rankings: readonly ImageRanking[], by: string): ImageRankingTally {
  const counted = rankings.filter((ranking) => ranking.by === by && ranking.state === "done");
  const kinds = [...Map.groupBy(counted, ({ kind }) => kind)].map(([kind, own]) => {
    const generators = scoresFrom(own);
    return {
      kind,
      rankings: own.length,
      shown: sumOf(generators, "shown"),
      favorites: sumOf(generators, "favorites"),
      rejected: sumOf(generators, "rejected"),
      generators,
    };
  });
  kinds.sort(
    (a, b) =>
      b.favorites / b.rankings - a.favorites / a.rankings ||
      a.rejected / a.shown - b.rejected / b.shown ||
      a.kind.localeCompare(b.kind),
  );
  return {
    format: "image-ranking-tally",
    version: 3,
    by,
    rankings: counted.length,
    kinds,
    generators: scoresFrom(counted),
  };
}
