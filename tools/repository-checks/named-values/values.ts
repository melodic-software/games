import { isCode } from "../imports.ts";
import { type CodeFiles, homeFolders, isHandwritten, lineOf, readText } from "../repository.ts";
import { parseCode } from "../syntax-tree.ts";
import { type Fact, factsAt, factsInJson, hasFacts } from "./facts.ts";
import type { Place } from "./left-by-folder.ts";
import { findMethods, type Method } from "./published-methods.ts";
import { unnamedNumber } from "./unnamed-numbers.ts";

export type FactPlace = Fact & { readonly path: string };

interface Values {
  readonly numbers: Place[];
  readonly methods: Place[];
  readonly facts: FactPlace[];
}

export function valuesIn(path: string, source: string): Values {
  const numbers: Place[] = [];
  const counts = new Map<Method, number>();
  const facts = new Map<string, FactPlace>();
  function record(one: Fact): void {
    const first = facts.get(one.name);
    if (!first) {
      facts.set(one.name, { path, ...one });
    } else if (one.isConstant && !first.isConstant) {
      facts.set(one.name, { ...first, isConstant: true });
    }
  }
  if (path.endsWith(".json")) {
    factsInJson(path, source).forEach(record);
  } else {
    const { nodes, comments } = parseCode(path, source);
    const methodOf = findMethods(source, comments);
    for (const place of nodes) {
      const name = unnamedNumber(place);
      if (name) {
        const method = methodOf(place.parents);
        if (method) {
          counts.set(method, (counts.get(method) ?? 0) + 1);
        } else {
          numbers.push({ path, name, line: lineOf(source, place.node.start) });
        }
      }
      for (const fact of factsAt(place)) {
        record({ ...fact, line: lineOf(source, place.node.start) });
      }
    }
  }
  const methods = [...counts].map(([{ line, address }, count]) => ({
    path,
    line,
    name: `${count} below ${address}`,
  }));
  return { numbers, methods, facts: [...facts.values()] };
}

export function readValues({ root, files }: CodeFiles): Values {
  const result: Values = { numbers: [], methods: [], facts: [] };
  for (const path of files) {
    if (isHandwritten(path) && (isCode(path) || hasFacts(path))) {
      const { numbers, facts, methods } = valuesIn(path, readText(root, path));
      result.numbers.push(...numbers);
      if (!homeFolders.starter.test(path)) {
        result.facts.push(...facts);
      }
      result.methods.push(...methods);
    }
  }
  return result;
}
