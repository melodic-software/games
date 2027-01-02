import { isCode } from "../imports.ts";
import type { Report } from "../report.ts";
import {
  type CodeFiles,
  isHandwritten,
  lineOf,
  parseJson,
  type Repository,
  readText,
  wordsOf,
} from "../repository.ts";
import type { Settings } from "../settings.ts";
import { isNode, type Node, nameOf, nodesIn } from "../syntax-tree.ts";

const lowestPort = 1025;
const highestPort = 65_534;

const isPort = (port: number): boolean =>
  Number.isInteger(port) && port >= lowestPort && port <= highestPort;
const isPortName = (name: string): boolean => wordsOf(name).some((word) => /^ports?$/.test(word));
const isListOfPorts = (path: string): boolean => /(^|\/)ports\.json$/.test(path);
const isTool = (path: string): boolean => /\/commands\/[^/]+\.tool\.json$/.test(path);
const isManifest = (path: string): boolean => /(^|\/)package\.json$/.test(path);
const mayNamePorts = (path: string): boolean =>
  isListOfPorts(path) || isTool(path) || isManifest(path);

function portsOfTool(path: string, source: string): number[] {
  const { input } = parseJson(path, source) as {
    input?: { properties?: { port?: { default?: number; description?: string } } };
  };
  const { default: port, description } = input?.properties?.port ?? {};
  if (!port) {
    return [];
  }
  return description?.includes("The next port") ? [port, port + 1] : [port];
}
const portsInJson = (path: string, source: string): number[] =>
  isListOfPorts(path) ? Object.values<number>(parseJson(path, source)) : portsOfTool(path, source);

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
  return (isNamed ? literalsIn(init ?? value ?? right) : []).map(Number).filter(isPort);
}

const ownAddress = /(?<![\w.-])(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)(?!\d)/g;
function portsInAddresses({ type, value }: Node): number[] {
  const text = type === "TemplateElement" ? (value as { raw: string }).raw : value;
  return typeof text === "string"
    ? [...text.matchAll(ownAddress)].map(([, port]) => Number(port)).filter(isPort)
    : [];
}

function nodesNamingPorts(path: string, source: string): Node[] {
  const mentionsPort = isPortName(source) || source.search(ownAddress) >= 0;
  return mentionsPort ? [...nodesIn(path, source)].map(({ node }) => node) : [];
}

interface PortClaim {
  readonly port: number;
  readonly line: number;
}

function claimsInJson(path: string, source: string): PortClaim[] {
  const places = new Map<number, Iterator<RegExpExecArray>>();
  return portsInJson(path, source).map((port) => {
    const found = places.get(port) ?? source.matchAll(new RegExp(`\\b${port}\\b`, "g"));
    places.set(port, found);
    return { port, line: lineOf(source, found.next().value?.index ?? 0) };
  });
}

const claimsInScripts = (source: string): PortClaim[] =>
  [...source.matchAll(/"(?:[^"\\]|\\.)*"/g)].flatMap(({ 0: script, index }) => {
    const ports = [...script.matchAll(/ --port[ =](\d+)/g)].map(([, port]) => Number(port));
    return [...new Set(ports)].map((port) => ({ port, line: lineOf(source, index) }));
  });

function claimsInCode(path: string, source: string): PortClaim[] {
  const claims = nodesNamingPorts(path, source).flatMap((node) =>
    [...portsNamedBy(node), ...portsInAddresses(node)].map((port) => ({
      port,
      line: lineOf(source, node.start),
    })),
  );
  return [...Map.groupBy(claims, ({ port }) => port).values()].flatMap(([first]) => first ?? []);
}

export function portsIn(path: string, source: string): PortClaim[] {
  if (isManifest(path)) {
    return claimsInScripts(source);
  }
  return path.endsWith(".json") ? claimsInJson(path, source) : claimsInCode(path, source);
}

interface FilesWithPorts extends CodeFiles, Pick<Repository, "selection"> {
  readonly settings: Pick<Settings, "vendorDirectories">;
}

/** Two programs on one computer cannot use the same port at the same time. */
export function checkPorts(held: FilesWithPorts, report: Report): void {
  const { root, files, selection, settings } = held;
  const claimsIn = (path: string) =>
    portsIn(path, readText(root, path)).map(({ port, line }) => ({
      port,
      where: `${path}:${line}`,
    }));
  const readable = files.filter(
    (path) => (isCode(path) || mayNamePorts(path)) && isHandwritten(settings, path),
  );
  if (!readable.some((path) => selection.includes(path) && claimsIn(path).length > 0)) {
    return;
  }
  const claims = readable.flatMap(claimsIn);
  for (const [port, places] of Map.groupBy(claims, (claim) => claim.port)) {
    if (places.length > 1) {
      const all = places.map(({ where }) => where);
      for (const [index, where] of all.entries()) {
        report.refuse(
          where,
          `claims port ${port}, as ${all.toSpliced(index, 1).join(", ")} does`,
          "Give each program its own port. If it is one program, keep the port in one file and import it",
        );
      }
    }
  }
}
