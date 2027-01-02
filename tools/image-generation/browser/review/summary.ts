import { languageNow } from "@melodic-software/localization";

import type { NamedPicture, NamedRound } from "./messages.ts";
import { word } from "./strings.ts";

export const bestOf = ({ pictures }: NamedRound): NamedPicture | undefined =>
  pictures.find(({ verdict }) => verdict === "best");

export function headlineOf(rounds: readonly NamedRound[]): string {
  const winners = rounds.flatMap((round) => bestOf(round)?.generator ?? []);
  const isAlone = rounds.length === 1;
  if (winners.length === 0) {
    return word(isAlone ? "end.noneInRound" : "end.noneInAny");
  }
  const wins = Map.groupBy(winners, (generator) => generator);
  const most = Math.max(...[...wins.values()].map(({ length }) => length));
  const leaders = [...wins]
    .filter(([, { length }]) => length === most)
    .map(([generator]) => generator);
  const generators = new Intl.ListFormat(languageNow(), { type: "conjunction" }).format(leaders);
  if (isAlone) {
    return word("end.leads", { generators });
  }
  const filling = { generators, wins: most, rounds: rounds.length };
  return word(leaders.length === 1 ? "end.leadsOne" : "end.leadsMany", filling);
}

export function whatIsNext({ pictures }: NamedRound): string {
  const kept = pictures.filter(({ verdict }) => verdict !== "rejected").length;
  if (kept === 0) {
    return word("end.nextNone");
  }
  return kept === 1 ? word("end.nextOne") : word("end.nextMany", { count: kept });
}
