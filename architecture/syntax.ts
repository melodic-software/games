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

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";

export const nodesIn = (path: string, code: string): Generator<Place> =>
  walk({ node: parseSync(path, code).program as unknown as Node, parents: [] });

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
