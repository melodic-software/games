import layout from "../layout.json" with { type: "json" };
import { isNode, type Node, textOf } from "../syntax-tree.ts";

const { shortestText } = layout.namedValues;
const ofThePlatform = [
  /^(application|audio|font|image|model|text|video)\//,
  /^\/?index\.html$|^\.json$/,
  /^(0\.0\.0|127\.0\.0\.1)$/,
  /^https?:\/\/www\.w3\.org\//,
  /^(x-)?content-[a-z-]+$|^no-(cache|store)$|^same-origin$|^utf-8$/,
  /^'[a-z-]+'$/,
];
const bareFileName = /^[^/]+\.(css|exe|html|js|jsonl?|lock|md|mjs|png|svg|ts|txt|wav|webp)$/;

/** Whether a text is an address, a file or a key of somebody here, and not a word of the platform. */
export const saysWhatItIs = (text: string): boolean =>
  text.length >= shortestText &&
  /[./:_-]/.test(text) &&
  !/\s|^\.{1,2}\//.test(text) &&
  !ofThePlatform.some((pattern) => pattern.test(text));
export const isBareFileName = (text: string): boolean => bareFileName.test(text);

export const unwrapped = (node: unknown): Node | undefined => {
  if (!isNode(node)) {
    return undefined;
  }
  return isNode(node.expression) ? unwrapped(node.expression) : node;
};

const wayToAKey =
  /^(Program|Export|Variable|Object|Property|TS(As|Satisfies)|Parenthesized)[A-Za-z]*$/;
const isBelowAKeyAtTheTop = (node: Node, parents: readonly Node[]): boolean =>
  parents.at(-1)?.type === "Property" &&
  parents.at(-1)?.key !== node &&
  parents.some(({ type }) => type === "VariableDeclarator") &&
  parents.every(({ type }) => wayToAKey.test(type));
/** Below a key only what holds a slash counts, because the compiler knows the words of a type. */
export const isConstantText = (node: Node, parents: readonly Node[]): boolean =>
  (textOf(node)?.includes("/") === true && isBelowAKeyAtTheTop(node, parents)) ||
  parents.some(({ type, init }) => type === "VariableDeclarator" && unwrapped(init) === node);
