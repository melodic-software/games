import { context, newId } from "./annotation.ts";
import type { Callout, Target } from "./generated/feedback-log.ts";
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
/** A judgment of the agent. The person has to trust it, so it needs proof. */
export interface NewRecommendation {
  /** Can have several lines. */
  readonly verdict: string;
  readonly evidence: readonly NewEvidence[];
}
/** What an agent says about one thing on a page. */
export interface NewCallout {
  readonly selector?: string;
  /** Words of the page: they say which of several things is meant, or are meant themselves. */
  readonly quote?: string;
  /** The frame that the thing is in, and the address of the document there. */
  readonly within?: { readonly source: string; readonly scope: FramesAround };
  /** Can have several lines. */
  readonly words: string;
  /** Left out, the callout is a note, which only explains or asks. */
  readonly recommendation?: NewRecommendation;
}

const lettersInAlphabet = 26;
/** What person and agent call a callout: A, B and so on, in the order in which they were given. */
export function letterOf(index: number): string {
  const letter = String.fromCharCode("A".charCodeAt(0) + (index % lettersInAlphabet));
  const before = Math.floor(index / lettersInAlphabet);
  return before === 0 ? letter : letterOf(before - 1) + letter;
}

type Part = Callout["body"][number];
function bodyOf({ words, recommendation }: NewCallout): Callout["body"] {
  const said = { type: "TextualBody", purpose: "describing", value: words } as const;
  if (!recommendation) {
    return [said];
  }
  const { verdict, evidence } = recommendation;
  const folded = evidence.flatMap(({ label, words: proof, links }): Part[] => {
    const id = newId();
    return [
      { type: "TextualBody", purpose: "describing", id, "sf:name": label, value: proof },
      ...links.map(
        ({ name, address }): Part => ({
          type: "SpecificResource",
          purpose: "linking",
          source: address,
          "sf:name": name,
          "sf:at": id,
        }),
      ),
    ];
  });
  return [said, { type: "TextualBody", purpose: "assessing", value: verdict }, ...folded];
}

function targetOf({ selector, quote, within }: NewCallout, page: string): Target {
  const path = selector === undefined ? [] : [{ type: "CssSelector", value: selector } as const];
  const said = quote === undefined ? [] : [{ type: "TextQuoteSelector", exact: quote } as const];
  const [first, ...others] = [...path, ...said];
  return {
    type: "SpecificResource",
    id: newId(),
    source: page,
    ...within,
    ...(first && { selector: [first, ...others] }),
  };
}

export const newCallout = (given: NewCallout, page: string, created: string): Callout => ({
  "@context": context,
  id: newId(),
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
}
/** What a callout says, each at its place. */
export function readCallout({ body }: Callout): Read {
  const parts: readonly Part[] = body;
  const texts = parts.filter((one) => one.type === "TextualBody");
  const links = parts.filter((one) => one.type === "SpecificResource");
  const verdict = texts.find((one) => one.purpose === "assessing")?.value;
  const linksOf = (id: string): NewLink[] =>
    links
      .filter((one) => one["sf:at"] === id)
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
  };
}
/** All that it claims, for whoever does not see it. */
export function claimOf(callout: Callout): string {
  const { words, verdict } = readCallout(callout);
  return [words, verdict].filter(Boolean).join("\n");
}
