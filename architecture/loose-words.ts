import { parseSync } from "vite";

interface Node {
  readonly type: string;
  readonly start: number;
  readonly [key: string]: unknown;
}

export interface LooseWord {
  readonly line: number;
  readonly text: string;
  /** "sure" stands where a person reads it. "likely" only looks like a sentence. "error" is the text of an error. */
  readonly kind: "sure" | "likely" | "error";
}

const namesOfShown =
  /^(?:label|group|help|note|title|alt|placeholder|aria-(?:label|valuetext|description)|ariaLabel|textContent|innerText|innerHTML|outerHTML)$/;
const namesForProgram = /^(?:class|className|style|type|role|rel|href|src|icon|key|code|font)$/;
const callsForProgram =
  /^(?:querySelector(?:All)?|closest|matches|setProperty|getPropertyValue|(?:add|remove)EventListener|toggle|add|remove|contains|createElement(?:NS)?|getContext|test|exec|replace(?:All)?|split|get|has)$/;
const keyName =
  /^(?:(?:Control|Shift|Alt)\+)*(?:[a-z]?|(?:Key|Digit)[A-Z0-9]|Arrow(?:Up|Down|Left|Right)?|Page(?:Up|Down)?|Home|End|Escape|Enter|Tab|Delete|Backspace|Space|Shift)$/i;

const isMarkup = (text: string): boolean => /<[a-z!/][^>]*>/i.test(text);
const shownAttributes = /\s(?:title|alt|placeholder|aria-label)=(?:"([^"]*)"|'([^']*)')/g;

function partSeenByPeople(text: string): string {
  if (!isMarkup(text)) {
    return text;
  }
  const attributes = [...text.matchAll(shownAttributes)].map(([, one, other]) => one ?? other);
  const between = text.replaceAll(/<(style|script)\b.*?<\/\1>/gis, " ").replaceAll(/<[^>]*>/g, " ");
  return [...attributes, between].join(" ").replaceAll(/\s+/g, " ").trim();
}

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";

function readsLikeWords(text: string): boolean {
  const words = text.trim().split(/\s+/);
  const isTitle = /^\P{L}*\p{Lu}\p{Ll}/u.test(text);
  const isNameOfProgram = words.length === 1 && /\p{Ll}\p{Lu}/u.test(text);
  const arePlain = words.every((word) => /^["'(]?[\p{L}\p{N}'’]+[.,:;!?)"']*$/u.test(word));
  return (isTitle && !isNameOfProgram) || (words.length > 2 && arePlain && /\p{L}{3}/u.test(text));
}

function nameOf(node: unknown): string {
  if (!isNode(node)) {
    return "";
  }
  return node.type === "MemberExpression"
    ? nameOf(node["property"])
    : String(node["name"] ?? node["value"] ?? "");
}

function textOf(node: Node): string {
  if (node.type === "Literal" && typeof node["value"] === "string") {
    return node["value"];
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
    case "AssignmentExpression":
      return parent["left"] === below ? "unread" : useUnder(nameOf(parent["left"]));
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

function useOf(node: Node, parents: readonly Node[]): Use {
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

/** Finds the words in one file of code that a person may read, and that belong in a file of words. */
export function looseWordsIn(path: string, code: string): LooseWord[] {
  const found: LooseWord[] = [];
  const visit = (node: Node, parents: readonly Node[]): void => {
    const text = partSeenByPeople(textOf(node));
    const kind = /\p{L}{2}/u.test(text) ? kindOf(text, useOf(node, parents)) : undefined;
    if (kind) {
      found.push({ line: code.slice(0, node.start).split("\n").length, text, kind });
    }
    for (const child of Object.values(node).flat().filter(isNode)) {
      visit(child, [...parents, node]);
    }
  };
  visit(parseSync(path, code).program as unknown as Node, []);
  return found;
}
