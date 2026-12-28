import type { Report } from "../report.ts";
import { isOthersCode, lineOf, matches, type Repository, readText } from "../repository.ts";
import { type Node, nameOf, nodesIn, type Place } from "../syntax-tree.ts";

const productionFiles = ["{libraries,tools,games,experiments}/**/*.ts"];
const testFiles = ["**/*.test.ts", "**/fixtures/**", "**/generated/**"];
const watchers = new Set(["MutationObserver", "ResizeObserver", "IntersectionObserver"]);
const functions = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const blocks = new Set([
  "BlockStatement",
  "StaticBlock",
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "SwitchStatement",
]);

function field(key: Node): string {
  return key.type === "PrivateIdentifier" ? `#${nameOf(key)}` : nameOf(key);
}

function receiver(node: Node): string {
  if (node.type === "ThisExpression") {
    return "this";
  }
  if (node.type === "MemberExpression") {
    const owner = receiver(node.object as Node);
    return owner ? `${owner}.${field(node.property as Node)}` : "";
  }
  return node.type === "Identifier" ? nameOf(node) : "";
}

function keptAs({ node, parents }: Place): string {
  const parent = parents.at(-1);
  if (parent?.type === "VariableDeclarator" && parent.init === node) {
    return nameOf(parent.id);
  }
  if (parent?.type === "AssignmentExpression" && parent.right === node) {
    return receiver(parent.left as Node);
  }
  if (parent?.type === "PropertyDefinition" && parent.value === node) {
    return `this.${field(parent.key as Node)}`;
  }
  return "";
}

interface Reference {
  readonly name: string;
  readonly parents: readonly Node[];
}

function bindingNames(pattern: Node | undefined): string[] {
  switch (pattern?.type) {
    case "Identifier":
      return [nameOf(pattern)];
    case "ObjectPattern":
      return (pattern.properties as Node[]).flatMap(bindingNames);
    case "Property":
      return bindingNames(pattern.value as Node);
    case "ArrayPattern":
      return (pattern.elements as Node[]).flatMap(bindingNames);
    case "RestElement":
      return bindingNames(pattern.argument as Node);
    case "AssignmentPattern":
      return bindingNames(pattern.left as Node);
    default:
      return [];
  }
}

// Why: a closure can mention a binding before its declaration, so references resolve after walking.
class Bindings {
  readonly #names = new Map<Node, Set<string>>();

  record({ node, parents }: Place): void {
    if (functions.has(node.type)) {
      this.#names.set(node, new Set((node.params as Node[]).flatMap(bindingNames)));
    } else if (node.type === "CatchClause") {
      this.#names.set(node, new Set(bindingNames(node.param as Node)));
    } else if (node.type === "VariableDeclarator") {
      const local = parents.at(-1)?.kind !== "var";
      const scope = parents.findLast(
        ({ type }) => type === "Program" || functions.has(type) || (local && blocks.has(type)),
      );
      if (scope) {
        const names = this.#names.get(scope) ?? new Set<string>();
        for (const name of bindingNames(node.id as Node)) {
          names.add(name);
        }
        this.#names.set(scope, names);
      }
    }
  }

  scopeOf({ name, parents }: Reference): Node | undefined {
    const [root = ""] = name.split(".");
    return parents.findLast((parent) =>
      root === "this" ? parent.type === "ClassBody" : this.#names.get(parent)?.has(root),
    );
  }
}

function missingTeardowns(path: string, text: string) {
  const bindings = new Bindings();
  const made: (Reference & { kind: string; start: number })[] = [];
  const ended: Reference[] = [];
  for (const place of nodesIn(path, text)) {
    const { node, parents } = place;
    bindings.record(place);
    if (node.type === "NewExpression" && watchers.has(nameOf(node.callee))) {
      made.push({ kind: nameOf(node.callee), name: keptAs(place), start: node.start, parents });
    } else if (node.type === "CallExpression") {
      const callee = node.callee as Node;
      if (callee.type === "MemberExpression" && nameOf(callee.property) === "disconnect") {
        ended.push({ name: receiver(callee.object as Node), parents });
      }
    }
  }
  return made.filter((watch) => {
    const scope = bindings.scopeOf(watch);
    return (
      !scope || !ended.some((end) => end.name === watch.name && bindings.scopeOf(end) === scope)
    );
  });
}

export function checkObservers(
  repository: Pick<Repository, "root" | "files">,
  report: Report,
): void {
  const { files, root } = repository;
  const production = files.filter(
    (path) => matches(path, productionFiles) && !matches(path, testFiles) && !isOthersCode(path),
  );
  for (const path of production) {
    const text = readText(root, path);
    if (!text.includes("Observer")) {
      continue;
    }
    for (const { kind, name, start } of missingTeardowns(path, text)) {
      report.refuse(
        `${path}:${lineOf(text, start)}`,
        `makes a ${kind} that nothing disconnects`,
        name
          ? `Call ${name}.disconnect() in the teardown that this module hands to its caller`
          : "Keep it in a const and call .disconnect() on it in the teardown of this module",
      );
    }
  }
}
