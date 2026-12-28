import { languageNow } from "@melodic-software/localization";

import type { RevealedSet } from "./messages.ts";
import { shareByLuck } from "./p-value.ts";
import { nameOf, word } from "./strings.ts";

interface Verdict {
  readonly headline: string;
  readonly proof: string;
  readonly rest: string;
}

const triesInOdds = 100;
const mostTimesInWords = 98;
const luckIsLikelyAbove = 0.2;
const luckIsPossibleAbove = 0.05;

/** How often that is, for a sentence that ends with it. */
export function oddsInWords(share: number): string {
  const times = Math.round(share * triesInOdds);
  if (times > mostTimesInWords) {
    return word("odds.nearlyAlways");
  }
  return times > 1 ? word("odds.often", { times }) : word("odds.seldom");
}

/** What such a share says about the makers, as a sentence. */
export function meaningOf(share: number): string {
  if (share > luckIsLikelyAbove) {
    return word("meaning.nothing");
  }
  return word(share > luckIsPossibleAbove ? "meaning.hint" : "meaning.real");
}

const setsInWords = (count: number): string =>
  word(count === 1 ? "sets.one" : "sets.many", { count });

function restOf(sets: readonly RevealedSet[]): string {
  const likings = sets.map(likingOf);
  return (["refused", "skipped"] as const)
    .map((liking) => ({ liking, count: likings.filter((one) => one === liking).length }))
    .filter(({ count }) => count > 0)
    .map(({ liking, count }) => word(`verdict.${liking}`, { sets: setsInWords(count) }))
    .join(" ");
}

const makersOf = ({ pictures }: RevealedSet): string[] => pictures.map(({ maker }) => maker);
const countDifferent = (makers: readonly string[]): number => new Set(makers).size;

/** Who leads, and how much of that could be luck. */
export function verdictOn(
  sets: readonly RevealedSet[],
  random: () => number = Math.random,
): Verdict {
  const rest = restOf(sets);
  const makers = sets.flatMap(makersOf);
  if (countDifferent(makers) <= 1) {
    return {
      headline: word("verdict.oneMaker", { maker: nameOf(makers[0] ?? "") }),
      proof: "",
      rest,
    };
  }
  const contests = sets.filter((set) => countDifferent(makersOf(set)) > 1);
  if (contests.length === 0) {
    return { headline: word("verdict.noContest"), proof: "", rest };
  }
  const decided = contests.filter(
    ({ state, pictures }) => state === "done" && pictures[0]?.place === 1,
  );
  const wins = Map.groupBy(decided, ({ pictures }) => pictures[0]?.maker ?? "");
  const most = Math.max(0, ...[...wins.values()].map(({ length }) => length));
  if (most === 0) {
    return { headline: word("verdict.noWinner"), proof: "", rest };
  }
  const leaders = [...wins].filter(([, won]) => won.length === most).map(([one]) => nameOf(one));
  const filling = { wins: most, sets: setsInWords(decided.length) };
  if (leaders.length > 1) {
    const tied = new Intl.ListFormat(languageNow(), { type: "conjunction" }).format(leaders);
    const proof = word("verdict.tieProof", { ...filling, makers: tied });
    return { headline: word("verdict.tie"), proof, rest };
  }
  const share = shareByLuck(decided.map(makersOf), most, random);
  const luck = word("verdict.luck", { wins: most, odds: oddsInWords(share) });
  return {
    headline: word("verdict.leads", { ...filling, maker: leaders[0] ?? "" }),
    proof: `${luck} ${meaningOf(share)}`,
    rest,
  };
}

/** The most liked first. */
export const likings = ["favorite", "kept", "partly", "refused", "skipped"] as const;
export type Liking = (typeof likings)[number];

/** What the keys say about a set. They never compare one set with another, so there are only groups. */
export function likingOf({ state, pictures }: RevealedSet): Liking {
  const refused = pictures.filter(({ place }) => place === 0).length;
  if (state !== "done") {
    return "skipped";
  }
  if (pictures.some(({ favorite }) => favorite)) {
    return "favorite";
  }
  if (refused === pictures.length) {
    return "refused";
  }
  return refused > 0 ? "partly" : "kept";
}
