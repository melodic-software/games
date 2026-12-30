import type { NewCallout } from "./callout.ts";

const measurement = "Measurement";
const sourcesNeeded = 3;

/**
 * A person has to trust a verdict, so it rests on a measurement or on three sources. Several pages of
 * one site are one source. A note claims nothing and needs neither.
 */
export function isProven({ recommendation }: Pick<NewCallout, "recommendation">): boolean {
  if (!recommendation) {
    return true;
  }
  const { evidence } = recommendation;
  const sites = evidence.flatMap(({ links }) => links.map(({ address }) => new URL(address).host));
  return (
    evidence.some(({ label, words }) => label === measurement && words !== "") ||
    new Set(sites).size >= sourcesNeeded
  );
}
