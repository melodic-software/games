import {
  letterOf,
  type NewCallout,
  type NewEvidence,
  type NewLink,
  type NewRecommendation,
} from "#core/callout.ts";
import type { Selectors } from "#core/selectors.ts";

import { WrongRequest } from "../../responses.ts";

export interface WrittenCallout extends Omit<NewCallout, "selectors" | "within"> {
  readonly selector?: string;
  readonly quote?: string;
  readonly frame?: string;
}
export function selectorsIn({ selector, quote }: WrittenCallout): Selectors {
  const text = { type: "TextQuoteSelector", exact: quote ?? "" } as const;
  if (selector === undefined) {
    return [text];
  }
  const path = { type: "CssSelector", value: selector } as const;
  return quote === undefined ? [path] : [path, text];
}
export const exampleOfCallout =
  '{"selector":"#save","text":"Too small for a finger","verdict":"Make it 44 px high","evidence":[{"label":"Measurement","text":"24 px high"}]}';
export const exampleOfNote = '{"selector":"#import","text":"This is where the import starts"}';
export const aboutVerdict = [
  "A verdict is every judgment: that something is wrong, is right as it is, would be better",
  'otherwise, or should change. It stands in "verdict", and the person sees its evidence and the',
  "number of its sources; several pages of one site are one. A callout without a verdict is a note:",
  'it only explains or asks, and the person sees that it is one. Its "links" stand under it as pages',
  "to read, not as evidence.",
];

type Fields = Readonly<Record<string, unknown>>;

function fieldsOf(given: unknown, what: string, names: readonly string[]): Fields {
  if (typeof given !== "object" || given === null || Array.isArray(given)) {
    throw new WrongRequest(`${what} is an object with ${names.join(", ")}.`);
  }
  const unknown = Object.keys(given).find((name) => !names.includes(name));
  if (unknown !== undefined) {
    throw new WrongRequest(`${what} has no "${unknown}". It has ${names.join(", ")}.`);
  }
  return given as Fields;
}
function textIn(fields: Fields, name: string, what: string): string {
  const { [name]: text = "" } = fields;
  if (typeof text !== "string") {
    throw new WrongRequest(`"${name}" of ${what} is a text.`);
  }
  return text.trim();
}
function neededIn(fields: Fields, name: string, what: string): string {
  const text = textIn(fields, name, what);
  if (text === "") {
    throw new WrongRequest(`${what} needs "${name}".`);
  }
  return text;
}
function listIn(fields: Fields, name: string, what: string): readonly unknown[] {
  const { [name]: list = [] } = fields;
  if (!Array.isArray(list)) {
    throw new WrongRequest(`"${name}" of ${what} is a list.`);
  }
  return list;
}

function linkOf(given: unknown): NewLink {
  const what = "A link";
  const fields = fieldsOf(given, what, ["name", "url"]);
  const url = neededIn(fields, "url", what);
  const canRunNoScript = URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);
  if (!canRunNoScript) {
    throw new WrongRequest(`"${url}" is no URL that begins with https:// or http://.`);
  }
  return { url, name: textIn(fields, "name", what) || new URL(url).host };
}
function evidenceOf(given: unknown): NewEvidence {
  const what = "A part of the evidence";
  const fields = fieldsOf(given, what, ["label", "text", "links"]);
  const part = {
    label: neededIn(fields, "label", what),
    text: textIn(fields, "text", what),
    links: listIn(fields, "links", what).map(linkOf),
  };
  if (part.text === "" && part.links.length === 0) {
    throw new WrongRequest(`"${part.label}" needs text or links.`);
  }
  return part;
}
function recommendationIn(fields: Fields, what: string): NewRecommendation | undefined {
  const verdict = textIn(fields, "verdict", what);
  const evidence = listIn(fields, "evidence", what).map(evidenceOf);
  if (verdict === "" && evidence.length > 0) {
    throw new WrongRequest(
      `${what} has evidence, but no "verdict" that it is for. ${aboutVerdict.join(" ")}`,
    );
  }
  return verdict === "" ? undefined : { verdict, evidence };
}
function referencesIn(fields: Fields, what: string): NewLink[] {
  const links = listIn(fields, "links", what).map(linkOf);
  if (links.length > 0 && textIn(fields, "verdict", what) !== "") {
    throw new WrongRequest(
      `${what} has a "verdict", so its links stand in a part of its evidence.`,
    );
  }
  return links;
}
function calloutOf(given: unknown, index: number): WrittenCallout {
  const what = `Callout ${letterOf(index)}`;
  const names = ["selector", "quote", "frame", "text", "links", "verdict", "evidence"];
  const fields = fieldsOf(given, what, names);
  const recommendation = recommendationIn(fields, what);
  const references = referencesIn(fields, what);
  const [selector, quote, frame] = ["selector", "quote", "frame"].map((name) =>
    textIn(fields, name, what),
  );
  if (!(selector || quote)) {
    throw new WrongRequest(`${what} needs "selector" or "quote", to say what it points to.`);
  }
  return {
    ...(selector && { selector }),
    ...(quote && { quote: quote.replaceAll(/\s+/g, " ") }),
    ...(frame && { frame }),
    text: neededIn(fields, "text", what),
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
    throw new WrongRequest(`The callouts are a list in JSON: [${exampleOfCallout}].`);
  }
  return list.map(calloutOf);
}
