import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { Ajv2020 } from "ajv/dist/2020.js";

import { refuse } from "./command-error.ts";
import { describeErrors } from "./describe-errors.ts";
import type { ToolCard } from "./generated/tool.ts";

type Part = Readonly<Record<string, unknown>>;
type Extension = Part & { readonly extends: string };

const isPart = (value: unknown): value is Part =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const takesAdapters = (node: unknown): boolean =>
  typeof node === "object" &&
  node !== null &&
  ((isPart(node) && typeof node["adapters"] === "string") ||
    Object.values(node).some((part) => takesAdapters(part)));
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const schemaNamed = (name: string): Part =>
  readJson(join(import.meta.dirname, `../schemas/${name}.schema.json`)) as Part;

const ajv = new Ajv2020({ strictTypes: false, verbose: true });
const checkCard = ajv.compile<ToolCard>(schemaNamed("tool"));

function merged(base: Part, own: Part, place = ""): Part {
  const changes = Object.entries(own).map(([key, value]) => {
    const before = base[key];
    const here = `${place}/${key}`;
    if (JSON.stringify(before) === JSON.stringify(value)) {
      return refuse(`${here} says the same as the card it extends. Leave it out.`);
    }
    return [key, isPart(before) && isPart(value) ? merged(before, value, here) : value];
  });
  return { ...base, ...Object.fromEntries(changes) };
}

function withBase(card: Part, folder: string): unknown {
  // Why: few cards extend another one, so the others must not pay for this schema.
  const checkExtension = ajv.compile<Extension>(schemaNamed("tool-extension"));
  if (!checkExtension(card)) {
    return refuse(describeErrors(checkExtension.errors, ""));
  }
  const { $schema: _schema, extends: address, ...own } = card;
  // Why: a linked tool must resolve that card from its own package, even in another repository.
  const base = readJson(createRequire(join(realpathSync(folder), "/")).resolve(address));
  if (!checkCard(base)) {
    return refuse(`${address} is no whole card: ${describeErrors(checkCard.errors, "")}`);
  }
  if (takesAdapters({ ...base })) {
    return refuse(
      `${address} takes adapters from a place only it can find, so none can extend it.`,
    );
  }
  return merged({ ...base }, own);
}

/** Reads a card, together with the card of another package that it extends. */
export function readCard(path: string): ToolCard {
  const own = readJson(path);
  const card = isPart(own) && Object.hasOwn(own, "extends") ? withBase(own, dirname(path)) : own;
  return checkCard(card) ? card : refuse(describeErrors(checkCard.errors, ""));
}
