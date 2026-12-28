import { lineOf } from "../repository.ts";
import { isNode, type Node, type parseCode } from "../syntax-tree.ts";

type Comments = ReturnType<typeof parseCode>["comments"];

export interface Method {
  readonly address: string;
  readonly line: number;
}

const webAddress = /https?:\/\/\S*[^\s.,;:)]/;

const isFunction = (node: unknown): boolean => isNode(node) && node.type.includes("Function");
function declaresAFunction({ type, declaration, declarations = [], value }: Node): boolean {
  if (isNode(declaration)) {
    return declaresAFunction(declaration);
  }
  const [only, ...others] = declarations as Node[];
  return (
    type.includes("Function") ||
    isFunction(value) ||
    (others.length === 0 && isFunction(only?.init))
  );
}

const isDirectlyAbove = (gap: string): boolean => /^[^\S\n]*\n?[^\S\n]*$/.test(gap);
function placesBelowAnAddress(source: string, comments: Comments): ReadonlyMap<number, Method> {
  const places = new Map<number, Method>();
  let last = 0;
  let address: string | undefined;
  for (const { start, end, value } of comments) {
    const before = isDirectlyAbove(source.slice(last, start)) ? address : undefined;
    address = before ?? webAddress.exec(value)?.[0];
    last = end;
    const next = end + source.slice(end).search(/\S/);
    if (address !== undefined && isDirectlyAbove(source.slice(end, next))) {
      places.set(next, { address, line: lineOf(source, next) });
    }
  }
  return places;
}

/** Finds the one function around a node that stands right below the address of its method. */
export function findMethods(
  source: string,
  comments: Comments,
): (parents: readonly Node[]) => Method | undefined {
  const below = placesBelowAnAddress(source, comments);
  return (parents) => {
    const method = parents.find((node) => below.has(node.start) && declaresAFunction(node));
    return method && below.get(method.start);
  };
}
