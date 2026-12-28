import { type Node, nameOf, type Place } from "../syntax-tree.ts";

interface Standing {
  readonly value: number;
  readonly below: Node;
  readonly parents: readonly Node[];
}

const counting = [0, 1, -1];
const scaleFactors = [2, 0.5];
const middleOfACell = 0.5;
const partsOfATurn = [2, 4, 0.5, 180];
const adding = ["+", "-"];
const scaling = ["*", "/"];
const doubling = [...scaling, "**", "%"];
const arithmetic = [...adding, ...doubling];
const argumentForDigits: Readonly<Record<string, number>> = {
  padEnd: 0,
  padStart: 0,
  parseInt: 1,
  stringify: 2,
  toFixed: 0,
  toPrecision: 0,
  toString: 0,
};
const wordsOfTheProgram = 2;

const wrapper = /^(TS(As|Satisfies|NonNull)Expression|ParenthesizedExpression)$/;
const typeOnly = /^TS(?!(As|Satisfies|NonNull)Expression|EnumMember)/;
const notAtTheTop = /Function|Class|Block/;

const isNumber = ({ type, value }: Node): boolean =>
  type === "Literal" && (typeof value === "number" || typeof value === "bigint");
const isSign = ({ type, operator }: Node): boolean =>
  type === "UnaryExpression" && adding.includes(String(operator));
const isOneOf = (signs: readonly string[], node: Node | undefined): boolean =>
  node?.type === "BinaryExpression" && signs.includes(String(node.operator));
const isMathCall = ({ type, callee }: Node): boolean =>
  type === "CallExpression" && nameOf((callee as Node).object) === "Math";
const isName = ({ type, computed }: Node): boolean =>
  type === "Identifier" || (type === "MemberExpression" && !computed);
const isIndex = (node: Node | undefined, below: Node | undefined): boolean =>
  node?.type === "MemberExpression" && node.computed === true && node.property === below;
const argumentAt = (node: Node | undefined, below: Node): number =>
  Array.isArray(node?.arguments) ? node.arguments.indexOf(below) : -1;

const scalesByTwo = ({ value, parents }: Standing): boolean =>
  scaleFactors.includes(Math.abs(value)) && isOneOf(doubling, parents.at(-1));
const isMiddleOfACell = ({ value, parents }: Standing): boolean =>
  Math.abs(value) === middleOfACell && isOneOf(adding, parents.at(-1));

function isPartOfATurn({ value, below, parents }: Standing): boolean {
  const parent = parents.at(-1);
  const other = (parent?.left === below ? parent.right : parent?.left) as Node;
  return (
    isOneOf(scaling, parent) &&
    partsOfATurn.includes(Math.abs(value)) &&
    nameOf(isSign(other) ? other.argument : other) === "PI"
  );
}

function isPlaceInAList({ below, parents }: Standing): boolean {
  const [parent, above] = parents.toReversed();
  return isIndex(parent, below) || (isOneOf(adding, parent) && isIndex(above, parent));
}

function isForDigits({ below, parents }: Standing): boolean {
  const call = parents.at(-1);
  return argumentForDigits[nameOf(call?.callee)] === argumentAt(call, below);
}

function skipsTheProgram({ value, below, parents }: Standing): boolean {
  const call = parents.at(-1);
  const callee = call?.callee as Node | undefined;
  const isFirst = argumentAt(call, below) === 0 && value === wordsOfTheProgram;
  return isFirst && nameOf(callee) === "slice" && nameOf(callee?.object) === "argv";
}

const needsNoName: readonly ((number: Standing) => boolean)[] = [
  ({ value }) => counting.includes(value),
  ({ parents }) => typeOnly.test(parents.at(-1)?.type ?? ""),
  ({ below, parents }) => parents.at(-1)?.key === below,
  scalesByTwo,
  isMiddleOfACell,
  isPartOfATurn,
  isPlaceInAList,
  isForDigits,
  skipsTheProgram,
];

function partsOf(node: Node): Node[] {
  if (wrapper.test(node.type)) {
    return [node.expression as Node];
  }
  if (isSign(node) || node.type === "SpreadElement") {
    return [node.argument as Node];
  }
  if (isOneOf(arithmetic, node)) {
    return [node.left as Node, node.right as Node];
  }
  return isMathCall(node) ? (node.arguments as Node[]) : [];
}
const isCalculation = (node: Node): boolean => isOneOf(arithmetic, node) || isMathCall(node);

function isMadeOfConstants(node: Node, mayUseNames: boolean): boolean {
  const parts = partsOf(node);
  return parts.length === 0
    ? isNumber(node) || (mayUseNames && isName(node))
    : parts.every((part) => isMadeOfConstants(part, mayUseNames));
}

function isPlainValue(node: Node | null): boolean {
  if (node === null || isName(node)) {
    return true;
  }
  if (/^(Literal|ArrayExpression|ObjectExpression)$/.test(node.type)) {
    return true;
  }
  const parts = isCalculation(node) ? [] : partsOf(node);
  return parts.length > 0 && parts.every(isPlainValue);
}
const isTable = ({ type, elements }: Node): boolean =>
  type === "ArrayExpression" && (elements as (Node | null)[]).every(isPlainValue);

const namedBy: Readonly<Record<string, string>> = {
  AssignmentPattern: "right",
  Property: "value",
  PropertyDefinition: "value",
  TSEnumMember: "initializer",
  VariableDeclarator: "init",
};

function hasName({ below, parents }: Standing): boolean {
  let value = below;
  let isCalculated = false;
  for (let depth = parents.length - 1; depth >= 0; depth -= 1) {
    const parent = parents[depth];
    if (!parent) {
      continue;
    }
    if (parent[namedBy[parent.type] ?? ""] === value) {
      const isAtTheTop = !parents.slice(0, depth).some(({ type }) => notAtTheTop.test(type));
      return !isCalculated || isMadeOfConstants(value, isAtTheTop);
    }
    isCalculated ||= isCalculation(parent);
    const isPartOfAValue = isCalculated ? partsOf(parent).length > 0 : isPlainValue(parent);
    if (!isPartOfAValue || (parent.type === "ArrayExpression" && !isTable(parent))) {
      return false;
    }
    value = parent;
  }
  return false;
}

function besideOf({ below, parents }: Standing): string {
  const parent = parents.at(-1);
  const place = argumentAt(parent, below);
  return place < 0 ? String(parent?.operator ?? parent?.type) : `argument ${place + 1}`;
}

function standingOf(node: Node, parents: readonly Node[]): Standing {
  const value = Number(node.value);
  const parent = parents.at(-1);
  if (parent === undefined || !isSign(parent)) {
    return { value, below: node, parents };
  }
  return {
    value: parent.operator === "-" ? -value : value,
    below: parent,
    parents: parents.slice(0, -1),
  };
}

export function unnamedNumber({ node, parents }: Place): string | undefined {
  if (!isNumber(node)) {
    return undefined;
  }
  const number = standingOf(node, parents);
  if (needsNoName.some((isReason) => isReason(number)) || hasName(number)) {
    return undefined;
  }
  return `${number.value} beside ${besideOf(number)}`;
}
