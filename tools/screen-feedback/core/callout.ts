import { context, newIdAlsoOnPlainHttp } from "./annotation.ts";
import type { FramesAround } from "./frames.ts";
import type { Callout, Target } from "./generated/feedback-log.ts";
import type { Selectors } from "./selectors.ts";

export interface NewLink {
  readonly name: string;
  readonly address: string;
}
export interface NewEvidence {
  readonly label: string;
  readonly words: string;
  readonly links: readonly NewLink[];
}
export interface NewRecommendation {
  readonly verdict: string;
  readonly evidence: readonly NewEvidence[];
}
export interface NewCallout {
  readonly selectors?: Selectors;
  readonly within?: { readonly source: string; readonly scope: FramesAround };
  readonly words: string;
  readonly recommendation?: NewRecommendation;
  readonly references?: readonly NewLink[];
}

const lettersInAlphabet = 26;
export function letterOf(index: number): string {
  const letter = String.fromCharCode("A".charCodeAt(0) + (index % lettersInAlphabet));
  const before = Math.floor(index / lettersInAlphabet);
  return before === 0 ? letter : letterOf(before - 1) + letter;
}

type Part = Callout["body"][number];
const linkTo = ({ name, address }: NewLink) =>
  ({ type: "SpecificResource", purpose: "linking", source: address, "sf:name": name }) as const;
function bodyOf({ words, recommendation, references = [] }: NewCallout): Callout["body"] {
  const said = { type: "TextualBody", purpose: "describing", value: words } as const;
  if (!recommendation) {
    return [said, ...references.map(linkTo)];
  }
  const { verdict, evidence } = recommendation;
  const folded = evidence.flatMap(({ label, words: shown, links }): Part[] => {
    const id = newIdAlsoOnPlainHttp();
    return [
      { type: "TextualBody", purpose: "describing", id, "sf:name": label, value: shown },
      ...links.map((link): Part => ({ ...linkTo(link), "sf:at": id })),
    ];
  });
  return [said, { type: "TextualBody", purpose: "assessing", value: verdict }, ...folded];
}

const targetOf = ({ selectors, within }: NewCallout, page: string): Target => ({
  type: "SpecificResource",
  id: newIdAlsoOnPlainHttp(),
  source: page,
  ...within,
  ...(selectors && { selector: selectors }),
});

export const newCallout = (given: NewCallout, page: string, created: string): Callout => ({
  "@context": context,
  id: newIdAlsoOnPlainHttp(),
  type: "Annotation",
  motivation: "describing",
  creator: { type: "Software" },
  created,
  target: [targetOf(given, page)],
  body: bodyOf(given),
});

export interface Read {
  readonly words: string;
  readonly verdict?: string;
  readonly evidence: readonly (NewEvidence & { readonly id: string })[];
  readonly references: readonly NewLink[];
}
export function readCallout({ body }: Callout): Read {
  const parts: readonly Part[] = body;
  const texts = parts.filter((one) => one.type === "TextualBody");
  const links = parts.filter((one) => one.type === "SpecificResource");
  const verdict = texts.find((one) => one.purpose === "assessing")?.value;
  const linksOf = (id?: string): NewLink[] =>
    links
      .filter((one) => ("sf:at" in one ? one["sf:at"] : undefined) === id)
      .map(({ source, "sf:name": name }) => ({ name, address: source }));
  return {
    words: texts
      .filter((one) => one.purpose === "describing" && !("id" in one))
      .map(({ value }) => value)
      .join("\n"),
    ...(verdict !== undefined && { verdict }),
    evidence: texts.flatMap((one) =>
      "id" in one
        ? [{ id: one.id, label: one["sf:name"], words: one.value, links: linksOf(one.id) }]
        : [],
    ),
    references: linksOf(),
  };
}
export const sourcesIn = (links: readonly NewLink[]): number =>
  new Set(links.map(({ address }) => new URL(address).host)).size;
export function claimOf(callout: Callout): string {
  const { words, verdict } = readCallout(callout);
  return [words, verdict].filter(Boolean).join("\n");
}
