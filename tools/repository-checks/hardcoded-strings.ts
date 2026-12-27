import { lineOf } from "./repository.ts";
import { type Node, nameOf, nodesIn, type Place } from "./syntax-tree.ts";

export interface LooseWord {
  readonly line: number;
  readonly text: string;
  /** "sure" stands where a person reads it. "likely" only looks like a sentence. "error" is the text of an error. */
  readonly kind: "sure" | "likely" | "error";
}

const namesOfShown =
  /^(?:label|group|help|note|title|alt|placeholder|aria-(?:label|valuetext|description)|ariaLabel|textContent|innerText|innerHTML|outerHTML)$/;
const namesForProgram =
  /^(?:class|className|style|type|role|rel|href|src|icon|key|code|font\w*|timeZone)$/;
const callsForProgram =
  /^(?:querySelector(?:All)?|closest|matches|setProperty|getPropertyValue|(?:add|remove)EventListener|toggle|add|remove|contains|createElement(?:NS)?|getContext|test|exec|replace(?:All)?|split|get|has|(?:get|set|remove)Item)$/;
const namesOfFonts = /,\s*(?:cursive|fantasy|monospace|(?:sans-)?serif|system-ui)$/;
const timeZones = new Set(Intl.supportedValuesOf("timeZone"));
const keyName =
  /^(?:(?:Control|Shift|Alt)\+)*(?:[a-z0-9]?|[A-G]b|(?:Key|Digit)[A-Z0-9]|Arrow(?:Up|Down|Left|Right)?|Page(?:Up|Down)?|Home|End|Esc(?:ape)?|Enter|Tab|Delete|Backspace|Space|Shift)$/i;

const isMarkup = (text: string): boolean => /<[a-z!/][^>]*>/i.test(text);
const tag = /<(?:"[^"]*"|'[^']*'|[^'">])*>/g;
const shownAttributes = /\s(?:title|alt|placeholder|aria-label)=(?:"([^"]*)"|'([^']*)')/g;
const notRead = /<!--.*?-->|<(head|kbd|noscript|script|style)\b.*?<\/\1>/gis;

const withoutSigns = (text: string): string =>
  text
    .replaceAll(/&#?\w+;/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

function partSeenByPeople(text: string): string {
  if (!isMarkup(text)) {
    return text;
  }
  const attributes = [...text.matchAll(shownAttributes)].map(([, one, other]) => one ?? other);
  const between = text.replaceAll(notRead, " ").replaceAll(tag, " ");
  return withoutSigns([...attributes, between].join(" "));
}

function readsLikeWords(text: string): boolean {
  const words = text.trim().split(/\s+/);
  const isTitle = /^\P{L}*\p{Lu}\p{Ll}/u.test(text);
  const isNameOfProgram =
    (words.length === 1 && /\p{Ll}\p{Lu}/u.test(text)) ||
    timeZones.has(text) ||
    namesOfFonts.test(text);
  const arePlain = words.every((word) => /^["'(]?[\p{L}\p{N}'’]+[.,:;!?)"']*$/u.test(word));
  return (isTitle && !isNameOfProgram) || (words.length > 2 && arePlain && /\p{L}{3}/u.test(text));
}

function textOf(node: Node): string {
  if (node.type === "Literal" && typeof node["value"] === "string") {
    return node["value"];
  }
  if (node.type === "JSXText") {
    return String(node["value"]);
  }
  if (node.type === "TemplateLiteral") {
    const pieces = node["quasis"] as { value: { cooked: string } }[];
    return pieces.map(({ value }) => value.cooked).join("0");
  }
  return "";
}

type Use = "read" | "thrown" | "unread" | "unknown";

function useUnder(name: string): Use {
  if (namesForProgram.test(name)) {
    return "unread";
  }
  return namesOfShown.test(name) ? "read" : "unknown";
}

function useIn(parent: Node, below: Node): Use | undefined {
  if (parent["source"] === below || /^TS(?!As|Non|Satisfies)/.test(parent.type)) {
    return "unread";
  }
  switch (parent.type) {
    case "Property":
      return parent["key"] === below ? "unread" : useUnder(nameOf(parent["key"]));
    case "JSXAttribute":
      return useUnder(nameOf(parent["name"]));
    case "AssignmentExpression":
      return useUnder(nameOf(parent["left"]));
    case "NewExpression":
      return /Error$/.test(nameOf(parent["callee"])) ? "thrown" : undefined;
    case "CallExpression":
      return useInCall(parent, below);
    case "BinaryExpression":
      return parent["operator"] === "+" ? undefined : "unread";
    case "MemberExpression":
      return "unread";
    default:
      return undefined;
  }
}

function useInCall(call: Node, below: Node): Use {
  const name = nameOf(call["callee"]);
  const given = call["arguments"] as Node[];
  if (name === "setAttribute") {
    return given[1] === below ? useUnder(nameOf(given[0])) : "unread";
  }
  return callsForProgram.test(name) ? "unread" : "unknown";
}

function useOf({ node, parents }: Place): Use {
  if (node.type === "JSXText") {
    return "read";
  }
  const around = [...parents, node];
  for (let place = parents.length - 1; place >= 0; place -= 1) {
    const [parent, below] = [around[place], around[place + 1]];
    const use = parent && below && useIn(parent, below);
    if (use) {
      return use;
    }
  }
  return "unknown";
}

function kindOf(text: string, use: Use): LooseWord["kind"] | undefined {
  if (use === "read") {
    return "sure";
  }
  if (use === "thrown") {
    return "error";
  }
  return use === "unknown" && readsLikeWords(text) && !keyName.test(text) ? "likely" : undefined;
}

const hasWord = (text: string): boolean => /\p{L}{2}/u.test(text);

/** Finds the words in one file of code that a person may read, and that belong in a file of words. */
export function looseWordsIn(path: string, code: string): LooseWord[] {
  return [...nodesIn(path, code)].flatMap((place) => {
    const text = partSeenByPeople(textOf(place.node));
    const kind = hasWord(text) ? kindOf(text, useOf(place)) : undefined;
    return kind ? [{ line: lineOf(code, place.node.start), text, kind }] : [];
  });
}

/** Finds them in a page, where people read everything between the tags. */
export function looseWordsInPage(page: string): LooseWord[] {
  const read = page.replaceAll(notRead, (part) => part.replaceAll(/[^\n]/g, " "));
  return [...read.matchAll(new RegExp(`${tag.source}|[^<]+`, "g"))].flatMap(
    ({ 0: part, index }) => {
      const text = withoutSigns(partSeenByPeople(part));
      const line = lineOf(page, index + part.search(/\S/));
      return hasWord(text) ? [{ line, text, kind: "sure" }] : [];
    },
  );
}
