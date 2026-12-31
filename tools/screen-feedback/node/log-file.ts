import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Ajv2020 } from "ajv/dist/2020.js";

import type { FeedbackLog, LogEvent } from "../core/generated/feedback-log.ts";
import schema from "../schemas/feedback-log.schema.json" with { type: "json" };
import requestSchema from "../schemas/feedback-request.schema.json" with { type: "json" };
import responseSchema from "../schemas/feedback-response.schema.json" with { type: "json" };

const nameOfLog = "feedback-log.json";

export class NotUsable extends Error {}

const known = { format: "feedback-log", version: 1 } as const;

export function writeLog(folder: string, events: readonly LogEvent[]): void {
  if (existsSync(folder) && !(statSync(folder).isDirectory() && readdirSync(folder).length === 0)) {
    throw new NotUsable(`"${folder}" is there already. Name a new folder.`);
  }
  mkdirSync(folder, { recursive: true });
  const log: FeedbackLog = { ...known, events: [...events] };
  writeFileSync(join(folder, nameOfLog), `${JSON.stringify(log, undefined, 2)}\n`);
}

function parsed(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new NotUsable(`"${file}" cannot be read: ${(error as Error).message}`);
  }
}

const { $defs } = schema;
const schemaWithPossibleTimes = {
  ...schema,
  $defs: { ...$defs, time: { ...$defs.time, format: "possible" } },
};
const dayMilliseconds = 24 * 3_600_000;
function isPossible(time: string): boolean {
  const read = new Date(time);
  return (
    !Number.isNaN(read.getTime()) &&
    read.toISOString() === time &&
    read.getTime() <= Date.now() + dayMilliseconds
  );
}

export function readLog(path: string): readonly LogEvent[] {
  const isFolder = statSync(path, { throwIfNoEntry: false })?.isDirectory();
  const file = isFolder ? join(path, nameOfLog) : path;
  const log = parsed(file);
  const { format, version } = Object(log);
  if (format === known.format && version !== known.version) {
    throw new NotUsable(
      `"${file}" is a feedback log of version ${JSON.stringify(version)}. This tool reads version ${known.version}. Nothing was read in.`,
    );
  }
  const checker = new Ajv2020({
    allowUnionTypes: true,
    verbose: true,
    formats: { possible: isPossible },
    schemas: {
      "feedback-log.schema.json": schemaWithPossibleTimes,
      "feedback-request.schema.json": requestSchema,
      "feedback-response.schema.json": responseSchema,
    },
  });
  if (!checker.validate<FeedbackLog>("feedback-log.schema.json", log)) {
    const wrongTime = checker.errors?.find(({ keyword }) => keyword === "format");
    if (wrongTime) {
      throw new NotUsable(
        `"${file}" has a time that does not exist or is still to come: ${wrongTime.data}. Nothing was read in.`,
      );
    }
    const { instancePath, message } = checker.errors?.[0] ?? {};
    throw new NotUsable(
      `"${file}" is no feedback log of version ${known.version}: ${instancePath || "it"} ${message}.`,
    );
  }
  return log.events;
}
