import { isCode } from "../imports.ts";
import type { Report } from "../report.ts";
import {
  type CodeFiles,
  homeFolders,
  isHandwritten,
  lineOf,
  readText,
  wordsOf,
} from "../repository.ts";
import { isNode, type Node, nameOf, nodesIn } from "../syntax-tree.ts";

const lowestPort = 1025;
const highestPort = 65_534;

const isPortName = (name: string): boolean => wordsOf(name).some((word) => /^ports?$/.test(word));
const isListOfPorts = (path: string): boolean => /(^|\/)ports\.json$/.test(path);
const isTool = (path: string): boolean => /\/commands\/[^/]+\.tool\.json$/.test(path);
const isManifest = (path: string): boolean => /(^|\/)package\.json$/.test(path);
const mayNamePorts = (path: string): boolean =>
  isListOfPorts(path) || isTool(path) || isManifest(path);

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
function portsInJson(path: string, source: string): number[] {
  if (isListOfPorts(path)) {
    return Object.values<number>(JSON.parse(source));
  }
  return isTool(path)
    ? portsOfTool(source)
    : [...source.matchAll(/ --port[ =](\d+)/g)].map(([, port]) => Number(port));
}

const literalsIn = (node: unknown): unknown[] => {
  if (!isNode(node)) {
    return [];
  }
  if (node.type === "ArrayExpression") {
    return (node["elements"] as unknown[]).flatMap(literalsIn);
  }
  if (node.type === "ObjectExpression") {
    return (node["properties"] as Node[]).flatMap(({ value }) => literalsIn(value));
  }
  return isNode(node["expression"]) ? literalsIn(node["expression"]) : [node["value"]];
};
const givesAName = /^(AssignmentPattern|Property|PropertyDefinition|VariableDeclarator)$/;
function portsNamedBy({ type, id, key, left, init, value, right }: Node): number[] {
  const isNamed = givesAName.test(type) && isPortName(nameOf(id ?? key ?? left));
  return (isNamed ? literalsIn(init ?? value ?? right) : [])
    .map(Number)
    .filter((port) => Number.isInteger(port) && port >= lowestPort && port <= highestPort);
}

function nodesNamingPorts(path: string, source: string): Node[] {
  // Why: reading a file into its nodes takes long, and few files have the word.
  return isPortName(source) ? [...nodesIn(path, source)].map(({ node }) => node) : [];
}

/** Each port that a file claims, with the line of its first claim. */
export function portsIn(path: string, source: string): Map<number, number> {
  const claims = path.endsWith(".json")
    ? portsInJson(path, source).map((port) => ({ port, start: source.indexOf(String(port)) }))
    : nodesNamingPorts(path, source).flatMap((node) =>
        portsNamedBy(node).map((port) => ({ port, start: node.start })),
      );
  return new Map(claims.reverse().map(({ port, start }) => [port, lineOf(source, start)]));
}

/** Two programs on one computer cannot use the same port at the same time. */
export function checkPorts({ root, files }: CodeFiles, report: Report): void {
  const claims = files
    .filter(
      (path) =>
        (isCode(path) || mayNamePorts(path)) &&
        isHandwritten(path) &&
        !homeFolders.starter.test(path),
    )
    .flatMap((path) =>
      [...portsIn(path, readText(root, path))].map(([port, line]) => ({
        port,
        where: `${path}:${line}`,
      })),
    );
  for (const [port, places] of Map.groupBy(claims, (claim) => claim.port)) {
    if (places.length > 1) {
      const all = places.map(({ where }) => where);
      for (const where of all) {
        report.refuse(
          where,
          `claims port ${port}, as ${all.filter((other) => other !== where).join(", ")} does`,
          "Give each program its own port. If it is one program, keep the port in one file and import it",
        );
      }
    }
  }
}
