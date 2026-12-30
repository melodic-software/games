import type { NewCallout, NewEvidence, NewLink } from "../core/callout.ts";

/** A callout as an agent writes it. The frame is still a selector on the page. */
export interface WrittenCallout extends Omit<NewCallout, "within"> {
  readonly frame?: string;
}
export const exampleOfCallout =
  '{"selector":"#save","words":"Too small for a finger","evidence":[{"label":"Measurement","words":"24 px high"}]}';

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
function calloutOf(given: unknown): WrittenCallout {
  const what = "A callout";
  const fields = fieldsOf(given, what, ["selector", "quote", "frame", "words", "evidence"]);
  const [selector, quote, frame] = ["selector", "quote", "frame"].map((name) =>
    textIn(fields, name, what),
  );
  if (!(selector || quote)) {
    throw new NotReadable('A callout needs "selector" or "quote", to say what it points to.');
  }
  return {
    ...(selector && { selector }),
    // Why: a page is quoted as it is read, without the line breaks of its source.
    ...(quote && { quote: quote.replaceAll(/\s+/g, " ") }),
    ...(frame && { frame }),
    words: neededIn(fields, "words", what),
    evidence: listIn(fields, "evidence", what).map(evidenceOf),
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
