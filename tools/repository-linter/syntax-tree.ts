import { parseSync } from "rolldown/utils";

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

const alreadyParsed = new Map<
  string,
  { readonly code: string; readonly places: readonly Place[] }
>();

export function nodesIn(path: string, code: string): readonly Place[] {
  const known = alreadyParsed.get(path);
  if (known?.code === code) {
    return known.places;
  }
  const places: Place[] = [];
  collect(parseSync(path, code).program as unknown as Node, [], places);
  alreadyParsed.set(path, { code, places });
  return places;
}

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

function collect(node: Node, parents: readonly Node[], places: Place[]): void {
  places.push({ node, parents });
  const above = [...parents, node];
  for (const key in node) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) {
        if (isNode(child)) {
          collect(child, above, places);
        }
      }
    } else if (isNode(value)) {
      collect(value, above, places);
    }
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
