import { context, newIdAlsoOnPlainHttp } from "./annotation.ts";
import type { FramesAround } from "./frames.ts";
import type { Callout, Target } from "./generated/feedback-log.ts";
import type { Selectors } from "./selectors.ts";

export interface NewLink {
  readonly name: string;
  readonly url: string;
}
export interface NewEvidence {
  readonly label: string;
  readonly text: string;
  readonly links: readonly NewLink[];
}
export interface NewFinding {
  readonly text: string;
  readonly evidence: readonly NewEvidence[];
}
export interface NewCallout {
  readonly selectors?: Selectors;
  readonly within?: { readonly source: string; readonly scope: FramesAround };
  readonly text: string;
  readonly finding?: NewFinding;
  readonly references?: readonly NewLink[];
}

const lettersInAlphabet = 26;
export function letterOf(index: number): string {
  const letter = String.fromCharCode("A".charCodeAt(0) + (index % lettersInAlphabet));
  const before = Math.floor(index / lettersInAlphabet);
  return before === 0 ? letter : letterOf(before - 1) + letter;
}

type Part = Callout["body"][number];
const linkTo = ({ name, url }: NewLink) =>
  ({ type: "SpecificResource", purpose: "linking", source: url, label: name }) as const;
function bodyOf({ text, finding, references = [] }: NewCallout): Callout["body"] {
  const said = { type: "TextualBody", purpose: "describing", value: text } as const;
  if (!finding) {
    return [said, ...references.map(linkTo)];
  }
  const { evidence } = finding;
  const collapsed = evidence.flatMap(({ label, text: value, links }): Part[] => {
    const id = newIdAlsoOnPlainHttp();
    return [
      { type: "TextualBody", purpose: "describing", id, label, value },
      ...links.map((link): Part => ({ ...linkTo(link), "sf:target": id })),
    ];
  });
  return [said, { type: "TextualBody", purpose: "assessing", value: finding.text }, ...collapsed];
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
  readonly text: string;
  readonly finding?: string;
  readonly evidence: readonly (NewEvidence & { readonly id: string })[];
  readonly references: readonly NewLink[];
}
export function readCallout({ body }: Callout): Read {
  const parts: readonly Part[] = body;
  const texts = parts.filter((one) => one.type === "TextualBody");
  const links = parts.filter((one) => one.type === "SpecificResource");
  const finding = texts.find((one) => one.purpose === "assessing")?.value;
  const linksOf = (id?: string): NewLink[] =>
    links
      .filter((one) => ("sf:target" in one ? one["sf:target"] : undefined) === id)
      .map(({ source, label: name }) => ({ name, url: source }));
  return {
    text: texts
      .filter((one) => one.purpose === "describing" && !("id" in one))
      .map(({ value }) => value)
      .join("\n"),
    ...(finding !== undefined && { finding }),
    evidence: texts.flatMap((one) =>
      "id" in one
        ? [{ id: one.id, label: one.label, text: one.value, links: linksOf(one.id) }]
        : [],
    ),
    references: linksOf(),
  };
}
export const sourcesIn = (links: readonly NewLink[]): number =>
  new Set(links.map(({ url }) => new URL(url).host)).size;
export function claimOf(callout: Callout): string {
  const { text, finding } = readCallout(callout);
  return [text, finding].filter(Boolean).join("\n");
}
