import type { NewCallout } from "./callout.ts";

const measurement = "Measurement";
const sourcesNeeded = 3;

/**
 * A callout is shown to a person who has to trust it, so it rests on a measurement or on three sources.
 * Several pages of one site are one source.
 */
export function isProven({ evidence }: Pick<NewCallout, "evidence">): boolean {
  const sites = evidence.flatMap(({ links }) => links.map(({ address }) => new URL(address).host));
  return (
    evidence.some(({ label, words }) => label === measurement && words !== "") ||
    new Set(sites).size >= sourcesNeeded
  );
}
