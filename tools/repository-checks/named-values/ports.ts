import layout from "../layout.json" with { type: "json" };
import { wordsOf } from "../repository.ts";
import { isNode, type Node, nameOf } from "../syntax-tree.ts";

const { lowestPort, highestPort } = layout.namedValues;
const isPortName = (name: string): boolean => wordsOf(name).some((word) => /^ports?$/.test(word));

const isListOfPorts = (path: string): boolean => /(^|\/)ports\.json$/.test(path);
const isTool = (path: string): boolean => /\/commands\/[^/]+\.tool\.json$/.test(path);
const isManifest = (path: string): boolean => /(^|\/)package\.json$/.test(path);
export const mayNamePorts = (path: string): boolean =>
  isListOfPorts(path) || isTool(path) || isManifest(path);

interface TakenPort {
  readonly port: number;
  readonly by: string;
}
function portsOfTool(source: string): number[] {
  const { input } = JSON.parse(source) as {
    input?: { properties?: { port?: { default?: number; description?: string } } };
  };
  const { default: port, description } = input?.properties?.port ?? {};
  if (!port) {
    return [];
  }
  return description?.includes("The next port") ? [port, port + 1] : [port];
}
export function portsInFile(path: string, source: string): TakenPort[] {
  if (isListOfPorts(path)) {
    return Object.entries<number>(JSON.parse(source)).map(([name, port]) => ({
      port,
      by: `${path}: ${name}`,
    }));
  }
  const ports = isTool(path)
    ? portsOfTool(source)
    : [...source.matchAll(/ --port[ =](\d+)/g)].map(([, port]) => Number(port));
  return ports.map((port) => ({ port, by: path }));
}

const literalsIn = (node: unknown): unknown[] => {
  if (!isNode(node)) {
    return [];
  }
  if (node.type === "ArrayExpression") {
    return (node.elements as unknown[]).flatMap(literalsIn);
  }
  if (node.type === "ObjectExpression") {
    return (node.properties as Node[]).flatMap(({ value }) => literalsIn(value));
  }
  return isNode(node.expression) ? literalsIn(node.expression) : [node.value];
};
const givesAName = /^(AssignmentPattern|Property|PropertyDefinition|VariableDeclarator)$/;
export function portsNamedBy({ type, id, key, left, init, value, right }: Node): number[] {
  const isNamed = givesAName.test(type) && isPortName(nameOf(id ?? key ?? left));
  return (isNamed ? literalsIn(init ?? value ?? right) : [])
    .map(Number)
    .filter((port) => Number.isInteger(port) && port >= lowestPort && port <= highestPort);
}
