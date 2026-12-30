import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Ajv2020 } from "ajv/dist/2020.js";

import type { Fact, FeedbackLog } from "../core/generated/feedback-log.ts";
import schema from "../schemas/feedback-log.schema.json" with { type: "json" };

// Why: a folder and not a file alone, because the files of the comments will stand beside it.
const nameOfLog = "feedback-log.json";

/** Nothing was read or written. The message says why, for whoever gave the path. */
export class NotUsable extends Error {}

/** Writes a new folder, so nothing that is there is mixed with it or lost. */
export function writeLog(folder: string, facts: readonly Fact[]): void {
  if (existsSync(folder) && !(statSync(folder).isDirectory() && readdirSync(folder).length === 0)) {
    throw new NotUsable(`"${folder}" is there already. Name a new folder.`);
  }
  mkdirSync(folder, { recursive: true });
  const log: FeedbackLog = { format: "feedback-log", version: 1, facts: [...facts] };
  writeFileSync(join(folder, nameOfLog), `${JSON.stringify(log, undefined, 2)}\n`);
}

function parsed(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new NotUsable(`"${file}" cannot be read: ${(error as Error).message}`);
  }
}

/** The facts in a folder that was exported, or in the file that is in it. */
export function readLog(path: string): readonly Fact[] {
  const isFolder = statSync(path, { throwIfNoEntry: false })?.isDirectory();
  const file = isFolder ? join(path, nameOfLog) : path;
  const log = parsed(file);
  const checker = new Ajv2020({ allowUnionTypes: true });
  if (!checker.validate<FeedbackLog>(schema, log)) {
    const { instancePath, message } = checker.errors?.[0] ?? {};
    throw new NotUsable(
      `"${file}" is no feedback log of version 1: ${instancePath || "it"} ${message}.`,
    );
  }
  return log.facts;
}
