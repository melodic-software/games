import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { slicesWithAgent } from "../browser/slices.ts";
import type { Some } from "../core/annotation.ts";
import { layers, readWritten } from "../core/settings.ts";
import { callerFolder } from "./caller-folder.ts";
import { readFrom, required, urlOf } from "./from-caller.ts";
import { isIdOfRequest } from "./request-id.ts";
import type { Request, Said, SessionRequest } from "./requests.ts";
import { WrongRequest } from "./responses.ts";
import { commandsWith } from "./slices.ts";

const statuses = ["in-progress", "done", "declined", "question"] as const;
const example = '{"comment":"c1","status":"done","text":"Made it wider"}';

export function readArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        store: { type: "string" },
        attach: { type: "string" },
        timeout: { type: "string" },
        scope: { type: "string" },
        page: { type: "string" },
        output: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    throw new WrongRequest((error as Error).message);
  }
}
export type Options = ReturnType<typeof readArguments>["values"];

function secondsOf(given: string): number {
  const seconds = Number(given);
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new WrongRequest(`--timeout is a whole number from 1, not "${given}".`);
  }
  return seconds;
}

const isKey = (given: unknown): given is string =>
  typeof given === "string" && /^c[1-9]\d*$/.test(given);
function keyOf(given: unknown): string {
  if (isKey(given) || isIdOfRequest(given)) {
    return given;
  }
  throw new WrongRequest(
    `A comment is called by its key, such as c1, not "${String(given)}". It is "comment" in the answers of listen and comments. A request is called by its id.`,
  );
}

function saidOf(given: Readonly<Record<string, unknown>>): Said {
  const { status, text: written } = given;
  const comment = keyOf(given.comment);
  const known = statuses.find((one) => one === status);
  if (!known) {
    throw new WrongRequest(`Say how it stands with ${comment}: ${statuses.join(", ")}.`);
  }
  if (written !== undefined && typeof written !== "string") {
    throw new WrongRequest(`The text for ${comment} is one text in quotes.`);
  }
  const said = written?.trim() ?? "";
  if (known === "in-progress" || known === "done") {
    return { comment, status: known, ...(said && { text: said }) };
  }
  return { comment, status: known, text: said };
}

function lineOf(given: unknown): Said {
  if (typeof given !== "object" || given === null) {
    throw new WrongRequest(`Each reply looks like ${example}, not ${JSON.stringify(given)}.`);
  }
  const unknown = Object.keys(given).find((name) => !["comment", "status", "text"].includes(name));
  if (unknown !== undefined) {
    throw new WrongRequest(`A reply has no "${unknown}". It has comment, status and text.`);
  }
  return saidOf(given as Record<string, unknown>);
}

async function readReplies(from: string): Promise<Some<Said>> {
  const given = await readFrom(from);
  let list: unknown;
  try {
    list = JSON.parse(given);
  } catch {
    throw new WrongRequest(`The replies are a list in JSON: [${example}].`);
  }
  const [first, ...rest] = Array.isArray(list) ? list.map(lineOf) : [];
  if (!first) {
    throw new WrongRequest(`The replies are a list with at least one: [${example}].`);
  }
  return [first, ...rest];
}

function setOf(name: string | undefined, text: string | undefined, layer = "user"): SessionRequest {
  const known = layers.find((one) => one === layer);
  if (name === undefined || !known) {
    throw new WrongRequest(
      `Say what to set: set textSize 120. --scope is one of: ${layers.join(", ")}.`,
    );
  }
  return {
    word: "set",
    scope: known,
    ...(text === undefined ? { name } : readWritten(name, text)),
  };
}

const folderOf = (given: string | undefined, orElse: string): string =>
  resolve(callerFolder, required(given, orElse));

interface Command {
  readonly most: number;
  parse(given: readonly string[], options: Options): Request | Promise<Request>;
}
const commands: Readonly<Record<SessionRequest["word"], Command>> = {
  open: {
    most: 1,
    parse: ([page], { attach }) => ({
      word: "open",
      url: urlOf(required(page, "Say which page: open http://localhost:5173")),
      ...(attach && { attach }),
    }),
  },
  listen: {
    most: 0,
    parse: (_, options) => ({
      word: "listen",
      ...(options.timeout !== undefined && { seconds: secondsOf(options.timeout) }),
    }),
  },
  ack: {
    most: 1,
    parse: ([batch]) => ({
      word: "ack",
      batch: required(batch, "Say which batch. Its id is in the answer of listen."),
    }),
  },
  progress: {
    most: 1,
    parse: ([step]) => ({
      word: "progress",
      text: required(step?.trim(), 'Say what you do: progress "Running all tests".'),
    }),
  },
  reply: {
    most: 3,
    parse: async ([first, status, said]) =>
      first && status === undefined && !isKey(first) && !/^\d+$/.test(first)
        ? { word: "reply", replies: await readReplies(first) }
        : { word: "reply", replies: [saidOf({ comment: first, status, text: said })] },
  },
  comments: {
    most: 1,
    parse: ([comment]) => ({
      word: "comments",
      ...(comment !== undefined && { comment: keyOf(comment) }),
    }),
  },
  settings: {
    most: 1,
    parse: ([name]) => ({ word: "settings", ...(name !== undefined && { name }) }),
  },
  set: { most: 2, parse: ([name, value], options) => setOf(name, value, options.scope) },
  export: {
    most: 0,
    parse: (_, { output }) => ({
      word: "export",
      output: folderOf(output, "Say where to: export --output <new folder>."),
    }),
  },
  import: {
    most: 1,
    parse: ([from]) => ({
      word: "import",
      from: folderOf(from, "Say which one: import <exported folder>."),
    }),
  },
  clear: { most: 0, parse: () => ({ word: "clear" }) },
  close: { most: 0, parse: () => ({ word: "close" }) },
};

const isOfSession = (word: string): word is SessionRequest["word"] => Object.hasOwn(commands, word);

export async function requestOf(
  [word = "", ...given]: readonly string[],
  options: Options,
): Promise<Request> {
  const command = isOfSession(word) ? commands[word] : commandsWith(slicesWithAgent).get(word);
  if (!command) {
    throw new WrongRequest(`There is no "${word}". Run: screen-feedback --help`);
  }
  if (given.length > command.most) {
    throw new WrongRequest(
      `"${given[command.most]}" is too much for "${word}". Put words in quotes.`,
    );
  }
  return command.parse(given, options);
}
