import { context, newIdAlsoOnPlainHttp } from "./annotation.ts";
import type { Callout, Target } from "./generated/feedback-log.ts";
import type { Selectors } from "./selectors.ts";
import type { FramesAround } from "./wire.ts";

export interface NewLink {
  readonly name: string;
  readonly address: string;
}
export interface NewEvidence {
  readonly label: string;
  readonly words: string;
  readonly links: readonly NewLink[];
}
/** A judgment of the agent, with what it rests on. Whether that is enough, the person decides. */
export interface NewRecommendation {
  /** Can have several lines. */
  readonly verdict: string;
  readonly evidence: readonly NewEvidence[];
}
/** What an agent says about one thing on a page. */
export interface NewCallout {
  /**
   * As the page describes it, so that it is found again after a change like the thing of a comment.
   * Missing: nothing fitted what the agent named, or several things did.
   */
  readonly selectors?: Selectors;
  /** The frame that the thing is in, and the address of the document there. */
  readonly within?: { readonly source: string; readonly scope: FramesAround };
  /** Can have several lines. */
  readonly words: string;
  /** Left out, the callout is a note, which only explains or asks. */
  readonly recommendation?: NewRecommendation;
  /** Pages that a note names for whoever wants to read more. */
  readonly references?: readonly NewLink[];
}

const lettersInAlphabet = 26;
/** What person and agent call a callout: A, B and so on, in the order in which they were given. */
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
  /** Missing: it is a note. */
  readonly verdict?: string;
  readonly evidence: readonly (NewEvidence & { readonly id: string })[];
  /** Of a note. The links of a recommendation belong to its evidence. */
  readonly references: readonly NewLink[];
}
/** What a callout says, each at its place. */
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
/** Several pages of one site are one source. */
export const sourcesIn = (links: readonly NewLink[]): number =>
  new Set(links.map(({ address }) => new URL(address).host)).size;
/** All that it claims, for whoever does not see it. */
export function claimOf(callout: Callout): string {
  const { words, verdict } = readCallout(callout);
  return [words, verdict].filter(Boolean).join("\n");
}
