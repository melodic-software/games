import { isCode } from "./imports.ts";
import { lineOf } from "./repository.ts";
import { isNode, type Node, nameOf, nodesIn, textOf } from "./syntax-tree.ts";

export interface StyleSource {
  readonly path: string;
  readonly module: string;
  readonly text: string;
}

export interface KnownVariables {
  readonly shared: readonly StyleSource[];
  readonly colors: readonly string[];
  readonly builtAtRunTime: readonly string[];
}

interface Use {
  readonly name: string;
  readonly index: number;
}

const anyEnding = "*";
const useWithoutFallback = /(?<![\w-])var\(\s*--([\w-]+)\s*\)/g;
const declaration =
  /(?<=@property\s+|setProperty\(\s*["'`])--(\w[\w-]*)|(?<![\w(-])--(\w[\w*-]*)(?=\s*:)/g;
const wholeName = /^--(\w[\w*-]*)$/;

function blankBetween(text: string, opening: string, closing: string): string {
  const lastClosing = text.lastIndexOf(closing);
  let result = "";
  let done = 0;
  let start = text.indexOf(opening);
  while (start !== -1 && start + opening.length <= lastClosing) {
    const end = text.indexOf(closing, start + opening.length) + closing.length;
    result += text.slice(done, start) + text.slice(start, end).replaceAll(/[^\n]/g, " ");
    done = end;
    start = text.indexOf(opening, done);
  }
  return result + text.slice(done);
}

const withoutComments = (text: string): string =>
  blankBetween(blankBetween(text, "/*", "*/"), "<!--", "-->");

const namesInStyle = (text: string): string[] =>
  [...withoutComments(text).matchAll(declaration)].map(([, set, given]) => set ?? given ?? "");

const usesInStyle = (text: string, start = 0): Use[] =>
  [...withoutComments(text).matchAll(useWithoutFallback)].map(({ index, 1: name = "" }) => ({
    name,
    index: start + index,
  }));

const isJoined = (node: Node): boolean => node.type === "BinaryExpression" && node.operator === "+";

function joinedText(node: unknown): string {
  if (!isNode(node)) {
    return anyEnding;
  }
  return isJoined(node)
    ? joinedText(node.left) + joinedText(node.right)
    : (textOf(node, anyEnding) ?? anyEnding);
}

const argumentOf = (call: Node, called: string, place: number): unknown =>
  call.type === "CallExpression" && nameOf(call.callee) === called
    ? (call.arguments as Node[])[place]
    : undefined;

function namesInCode({ path, text }: StyleSource): string[] {
  return nodesIn(path, text).flatMap(({ node }) => {
    const given = node.type === "Property" ? node.key : argumentOf(node, "setProperty", 0);
    if (given) {
      return wholeName.exec(joinedText(given))?.[1] ?? [];
    }
    return isJoined(node) || textOf(node, anyEnding) ? namesInStyle(joinedText(node)) : [];
  });
}

function usesInCode({ path, text }: StyleSource): Use[] {
  return nodesIn(path, text).flatMap((place) => {
    const { node } = place;
    const token = argumentOf(node, "tokenOf", 1);
    if (isNode(token)) {
      const name = textOf(token);
      return name === undefined ? [] : [{ name, index: token.start }];
    }
    const isText = node.type === "TemplateElement" || typeof node.value === "string";
    return isText ? usesInStyle(text.slice(node.start, Number(node.end)), node.start) : [];
  });
}

const namesIn = (source: StyleSource): string[] =>
  isCode(source.path) ? namesInCode(source) : namesInStyle(source.text);

const usesIn = (source: StyleSource): Use[] =>
  isCode(source.path) ? usesInCode(source) : usesInStyle(source.text);

function matcherOf(names: readonly string[]): (name: string) => boolean {
  const whole = new Set(names);
  const beginnings = names
    .filter((name) => name.includes(anyEnding))
    .map((name) => name.slice(0, name.indexOf(anyEnding)));
  return (name) => whole.has(name) || beginnings.some((beginning) => name.startsWith(beginning));
}

export function undeclaredVariables(
  sources: readonly StyleSource[],
  { shared, colors, builtAtRunTime }: KnownVariables,
): string[] {
  const knownEverywhere = [...colors, ...builtAtRunTime, ...shared.flatMap(namesIn)];
  return [...Map.groupBy(sources, ({ module }) => module).values()].flatMap((ofModule) => {
    const isKnown = matcherOf([...knownEverywhere, ...ofModule.flatMap(namesIn)]);
    return ofModule.flatMap((source) =>
      usesIn(source)
        .filter(({ name }) => !isKnown(name))
        .map(({ name, index }) => `${source.path}:${lineOf(source.text, index)}: --${name}`),
    );
  });
}
