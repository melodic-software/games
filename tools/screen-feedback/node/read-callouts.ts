import {
  letterOf,
  type NewCallout,
  type NewEvidence,
  type NewLink,
  type NewRecommendation,
} from "../core/callout.ts";
import type { Selectors } from "../core/selectors.ts";

/** A callout as an agent writes it. The page has not said yet what it points to. */
export interface WrittenCallout extends Omit<NewCallout, "selectors" | "within"> {
  readonly selector?: string;
  /** Words of the page: they say which of several things is meant, or are meant themselves. */
  readonly quote?: string;
  /** The selector of the frame that the thing is in. */
  readonly frame?: string;
}
export function selectorsIn({ selector, quote }: WrittenCallout): Selectors {
  const words = { type: "TextQuoteSelector", exact: quote ?? "" } as const;
  if (selector === undefined) {
    return [words];
  }
  const path = { type: "CssSelector", value: selector } as const;
  return quote === undefined ? [path] : [path, words];
}
export const exampleOfCallout =
  '{"selector":"#save","words":"Too small for a finger","verdict":"Make it 44 px high","evidence":[{"label":"Measurement","words":"24 px high"}]}';
export const exampleOfNote = '{"selector":"#import","words":"This is where the import starts"}';
/** For whoever writes callouts, in the help and in a refusal. */
export const aboutVerdict = [
  "A verdict is every judgment: that something is wrong, is right as it is, would be better",
  'otherwise, or should change. It stands in "verdict", and the person sees its evidence and the',
  "number of its sources; several pages of one site are one. A callout without a verdict is a note:",
  'it only explains or asks, and the person sees that it is one. Its "links" stand under it as pages',
  "to read, not as evidence.",
];

type Fields = Readonly<Record<string, unknown>>;

/** What an agent wrote is not a list of callouts. The message says what to change. */
export class NotReadable extends Error {}

// Why: words under another name would be lost, and nobody would say so.
function fieldsOf(given: unknown, what: string, names: readonly string[]): Fields {
  if (typeof given !== "object" || given === null || Array.isArray(given)) {
    throw new NotReadable(`${what} is an object with ${names.join(", ")}.`);
  }
  const unknown = Object.keys(given).find((name) => !names.includes(name));
  if (unknown !== undefined) {
    throw new NotReadable(`${what} has no "${unknown}". It has ${names.join(", ")}.`);
  }
  return given as Fields;
}
function textIn(fields: Fields, name: string, what: string): string {
  const { [name]: text = "" } = fields;
  if (typeof text !== "string") {
    throw new NotReadable(`"${name}" of ${what} is a text.`);
  }
  return text.trim();
}
function neededIn(fields: Fields, name: string, what: string): string {
  const text = textIn(fields, name, what);
  if (text === "") {
    throw new NotReadable(`${what} needs "${name}".`);
  }
  return text;
}
function listIn(fields: Fields, name: string, what: string): readonly unknown[] {
  const { [name]: list = [] } = fields;
  if (!Array.isArray(list)) {
    throw new NotReadable(`"${name}" of ${what} is a list.`);
  }
  return list;
}

function linkOf(given: unknown): NewLink {
  const what = "A link";
  const fields = fieldsOf(given, what, ["name", "address"]);
  const address = neededIn(fields, "address", what);
  // Why: the person presses it, and an address of another kind could run a script.
  if (!(URL.canParse(address) && /^https?:$/.test(new URL(address).protocol))) {
    throw new NotReadable(`"${address}" is no address that begins with https:// or http://.`);
  }
  return { address, name: textIn(fields, "name", what) || new URL(address).host };
}
function evidenceOf(given: unknown): NewEvidence {
  const what = "A part of the evidence";
  const fields = fieldsOf(given, what, ["label", "words", "links"]);
  const part = {
    label: neededIn(fields, "label", what),
    words: textIn(fields, "words", what),
    links: listIn(fields, "links", what).map(linkOf),
  };
  if (part.words === "" && part.links.length === 0) {
    throw new NotReadable(`"${part.label}" needs words or links.`);
  }
  return part;
}
// Why: evidence without a verdict is a claim that would pass for a note.
function recommendationIn(fields: Fields, what: string): NewRecommendation | undefined {
  const verdict = textIn(fields, "verdict", what);
  const evidence = listIn(fields, "evidence", what).map(evidenceOf);
  if (verdict === "" && evidence.length > 0) {
    throw new NotReadable(
      `${what} has evidence, but no "verdict" that it is for. ${aboutVerdict.join(" ")}`,
    );
  }
  return verdict === "" ? undefined : { verdict, evidence };
}
function referencesIn(fields: Fields, what: string): NewLink[] {
  const links = listIn(fields, "links", what).map(linkOf);
  if (links.length > 0 && textIn(fields, "verdict", what) !== "") {
    throw new NotReadable(`${what} has a "verdict", so its links stand in a part of its evidence.`);
  }
  return links;
}
function calloutOf(given: unknown, index: number): WrittenCallout {
  const what = `Callout ${letterOf(index)}`;
  const names = ["selector", "quote", "frame", "words", "links", "verdict", "evidence"];
  const fields = fieldsOf(given, what, names);
  const recommendation = recommendationIn(fields, what);
  const references = referencesIn(fields, what);
  const [selector, quote, frame] = ["selector", "quote", "frame"].map((name) =>
    textIn(fields, name, what),
  );
  if (!(selector || quote)) {
    throw new NotReadable(`${what} needs "selector" or "quote", to say what it points to.`);
  }
  return {
    ...(selector && { selector }),
    // Why: a page is quoted as it is read, without the line breaks of its source.
    ...(quote && { quote: quote.replaceAll(/\s+/g, " ") }),
    ...(frame && { frame }),
    words: neededIn(fields, "words", what),
    ...(recommendation && { recommendation }),
    ...(references.length > 0 && { references }),
  };
}

export function readCallouts(json: string): WrittenCallout[] {
  let list: unknown;
  try {
    list = JSON.parse(json);
  } catch {
    list = undefined;
  }
  if (!Array.isArray(list)) {
    throw new NotReadable(`The callouts are a list in JSON: [${exampleOfCallout}].`);
  }
  return list.map(calloutOf);
}
