import { parseSync } from "vite";

export interface Node {
  readonly type: string;
  readonly start: number;
  readonly [key: string]: unknown;
}

export interface Place {
  readonly node: Node;
  /** From the whole file down to the one right above. */
  readonly parents: readonly Node[];
}

export const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";

export function parseCode(path: string, code: string) {
  const { program, comments } = parseSync(path, code);
  return { nodes: walk({ node: program as unknown as Node, parents: [] }), comments };
}

export const nodesIn = (path: string, code: string): Generator<Place> =>
  parseCode(path, code).nodes;

export function textOf(node: Node, interpolation?: string): string | undefined {
  if (node.type === "TemplateLiteral") {
    const pieces = node["quasis"] as { value: { cooked: string | null } }[];
    if (interpolation === undefined) {
      return pieces.length === 1 ? (pieces[0]?.value.cooked ?? undefined) : undefined;
    }
    return pieces.map(({ value }) => value.cooked).join(interpolation);
  }
  return node.type === "Literal" && typeof node["value"] === "string" ? node["value"] : undefined;
}

function* walk({ node, parents }: Place): Generator<Place> {
  yield { node, parents };
  const above = [...parents, node];
  for (const child of Object.values(node).flat().filter(isNode)) {
    yield* walk({ node: child, parents: above });
  }
}

export function nameOf(node: unknown): string {
  if (!isNode(node)) {
    return "";
  }
  return node.type === "MemberExpression"
    ? nameOf(node["property"])
    : String(node["name"] ?? node["value"] ?? "");
}
