import type { ImageRanking } from "../generated/image-ranking.ts";
import type { ImageRankingTally } from "../generated/image-ranking-tally.ts";

type Score = ImageRankingTally["makers"][number];

function scoreOf(scores: Map<string, Score>, maker: string): Score {
  const score = scores.get(maker) ?? {
    maker,
    shown: 0,
    alone: 0,
    places: [],
    refused: 0,
    favorites: 0,
  };
  scores.set(maker, score);
  return score;
}

function addPlace(score: Score, place: number): void {
  while (score.places.length <= place) {
    score.places.push(0);
  }
  score.places[place] = (score.places[place] ?? 0) + 1;
}

function addRanking(scores: Map<string, Score>, { ranked, refused }: ImageRanking): void {
  const makers = new Set([...ranked, ...refused].map(({ maker }) => maker));
  for (const [place, { maker, favorite }] of ranked.entries()) {
    const score = scoreOf(scores, maker);
    score.shown += 1;
    score.favorites += favorite ? 1 : 0;
    if (makers.size > 1) {
      addPlace(score, place);
    } else {
      score.alone += 1;
    }
  }
  for (const { maker } of refused) {
    const score = scoreOf(scores, maker);
    score.shown += 1;
    score.refused += 1;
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
  return a.refused - b.refused || a.maker.localeCompare(b.maker);
}

function scoresFrom(rankings: readonly ImageRanking[]): Score[] {
  const scores = new Map<string, Score>();
  for (const ranking of rankings) {
    addRanking(scores, ranking);
  }
  return [...scores.values()].sort(compareScores);
}

const sumOf = (scores: readonly Score[], part: "shown" | "refused" | "favorites"): number =>
  scores.reduce((sum, score) => sum + score[part], 0);

/** Adds up what one person ranked, and only rankings that are done. */
export function tallyOf(rankings: readonly ImageRanking[], by: string): ImageRankingTally {
  const counted = rankings.filter((ranking) => ranking.by === by && ranking.state === "done");
  const kinds = [...Map.groupBy(counted, ({ kind }) => kind)].map(([kind, own]) => {
    const makers = scoresFrom(own);
    return {
      kind,
      rankings: own.length,
      shown: sumOf(makers, "shown"),
      favorites: sumOf(makers, "favorites"),
      refused: sumOf(makers, "refused"),
      makers,
    };
  });
  kinds.sort(
    (a, b) =>
      b.favorites / b.rankings - a.favorites / a.rankings ||
      a.refused / a.shown - b.refused / b.shown ||
      a.kind.localeCompare(b.kind),
  );
  return {
    format: "image-ranking-tally",
    version: 2,
    by,
    rankings: counted.length,
    kinds,
    makers: scoresFrom(counted),
  };
}
