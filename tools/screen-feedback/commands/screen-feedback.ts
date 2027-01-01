import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { text } from "node:stream/consumers";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { patienceMinutes } from "../core/agent-now.ts";
import type { Some } from "../core/annotation.ts";
import { openSettings } from "../core/open-settings.ts";
import { allowedBy, allowedPlaces, allRules, layers, readWritten } from "../core/settings.ts";
import { answerSettings } from "../node/answer-settings.ts";
import { callProcess, startProcess } from "../node/call-process.ts";
import { callerFolder } from "../node/caller-folder.ts";
import {
  findStore,
  knownStores,
  makeStore,
  type Store,
  storeIn,
  workingCopyOf,
} from "../node/find-store.ts";
import {
  aboutVerdict,
  exampleOfCallout,
  exampleOfNote,
  NotReadable,
  readCallouts,
} from "../node/read-callouts.ts";
import { isIdOfRequest, readRequest } from "../node/read-request.ts";
import { exitCodes, type Request, type Response, refusal, type Said } from "../node/requests.ts";
import { settingsFiles } from "../node/settings-files.ts";

const statuses = ["in-progress", "done", "declined", "question"] as const;
const example = '{"comment":"c1","status":"done","text":"Made it wider"}';
const linesOfSettings = allRules
  .map(([name, rule]) => `      ${name.padEnd(12)} ${rule.default}  (${allowedBy(rule)})`)
  .join("\n");
const schemas = resolve(import.meta.dirname, "../schemas");
const whereExamplesAre = `Start from an example: feedback-request.choose, .guide or .approve in ${schemas}/examples.`;
const help = `A person points at a running page and says what is wrong; you answer, and they see it there.

  screen-feedback open <url or file> [--attach <browser>]
      Shows the page with the tool in a window for the person. The next page opens in the same tab.
      On WSL it is Chrome of Windows, elsewhere Chromium on this computer, both with an empty
      profile. When Chrome of Windows cannot open, no other browser takes its place, and the answer
      says why: repair that, or name a browser that is open with --attach.
      A page that is shown already is not loaded again: the person reloads it, and loses no words.
      --attach uses a browser that is already open: its debugging URL (http://127.0.0.1:9222),
      or the "endpoint" that "playwright-cli list --all --json" shows for a session.
  screen-feedback listen [--timeout <seconds>]
      Waits until the person sends something, prints all that waits, and ends. It changes no comment,
      so it may be stopped and started again. With --timeout it ends after that time in any case.
      One listens at a time: a new one ends the one before.
      "unsentCount" in the answers of open, listen and comments is how many comments and replies the
      person has begun and not sent, and "unsentSince" is when the first was begun. Only the person
      can send them, and you do not get their words: ask whether they meant to.
  screen-feedback ack <batch>
      Says that you have read a batch. Until then it comes again.
  screen-feedback reply <comment> <in-progress|done|declined|question> [text]
      Shows your reply beside the comment. A question and a refusal need a text.
      A comment is called by its key, such as c1. The person sees its "number" on its "page", and
      each page begins with 1: say these two when you talk to the person.
  screen-feedback progress <text>
      Shows what you do now when it belongs to no single comment, such as "Running all tests". It
      stays until you say something else or begin to listen, for ${patienceMinutes} minutes at most.
  screen-feedback reply <file or ->
      Several at once, all or none: [{"comment":"c1","status":"done","text":"Made it wider"}]
  screen-feedback callouts <file or -> [--page <url>]
      Shows callouts beside things on the page, recommendations and notes. To list what the person
      said, use "comments".
      [${exampleOfCallout},
       ${exampleOfNote}]
      They take the place of all callouts that the page had; [] takes them away. Each points to one
      thing: by a CSS "selector" that fits nothing else, by a "quote" of words that stand there
      once, or by both when the quote is all that the thing says. "frame" is the selector of the
      frame that it is in. The page is asked what stands there, so the callout stays with that thing
      when the page changes. On a page that is not open yet nobody can ask, and there a thing without
      an id needs a quote. "text" can have several lines. The evidence is folded under its labels
      and can have "links": [{"name":"WCAG 2.2","url":"https://…"}], like a note.
      ${aboutVerdict.join("\n      ")}
      Evidence without a verdict is refused.
      The answer gives each one its letter, which the person sees too, and its kind, and names those
      in "notFound" whose thing was not found. The person can comment on a callout.
  screen-feedback request <file or -> [--page <url>]
      Shows what you want from the person beside the page: what to look at, to try, to choose or to
      judge. It is a file of data without HTML and code, and takes the place of the request before.
      It has steps. A step can say something ("text"), point at something ("target"), show the page in a
      state ("sets", "page"), let values be tuned ("tunes") and ask ("questions"). Use only what the task
      needs; one step with one question is normal. Kinds of question: single-select,
      multi-select, number, text, and mark, where the person points at the page.
      "tunes" and "sets" use the names of "values", which you describe in the file. What was tuned
      comes back by itself, also without a question. When something has changed, "before" names the
      values that show the page as it was, and the person can switch.
      An option can set values while it is chosen ("sets"), and can need text or a mark ("needs").
      "suggestion" shows what you would answer and why. It is never chosen beforehand.
      Left out: "page" is the page that is open; "minItems" is 0 and "maxItems" is all; "send" is
      "together", at the end, while "at-once" sends each answer.
      The person can always comment on anything, answer in own words, skip, and ask you something, so
      do not ask for that. A question to you gets a reply like a comment: reply <request> done "...".
      Never ask for passwords or keys. When the person only looks and comments, open is enough.
      ${whereExamplesAre}
      All fields: ${schemas}/feedback-request.schema.json
  screen-feedback withdraw <request>
      Takes a request away when you no longer need the answers. The person sees that it is gone. What
      they sent stays, and what they had begun they can still send.
  screen-feedback comments [<comment or request>]
      Lists what was sent so far, or shows one comment or request with everything said about it.
      View the screenshots before you reply. "screenshots" has one entry per mark, captured when it
      was made: "marked" and "unmarked" are paths, "viewport" is the size of what was visible.
      Password, payment and one-time-code fields and [data-private] are blank. "noScreenshot" says why
      there is none. "files" are the attachments, each with its "path". "missingFiles" could not be
      kept: ask for one if you need it. "details" is what went before the comment: "breadcrumbs" are
      the last actions, page errors and failed requests, "browser" is the browser. "leftOut" names
      what is off or what the person removed. "rewordings" are words to put in place of others.
  screen-feedback settings [<name>]
      What can be set: the value now, who set it, what else is allowed, and mistakes in the files.
  screen-feedback set <name> [<value>] [--scope user|repository]
      Sets it for this user on every page, or for everybody in this repository, in its file
      .screen-feedback/settings.json. An open window shows it at once. What the user has set wins
      over the repository. Without a value it is reset. The settings and their defaults:
${linesOfSettings}
      Where a window stands: set windows.panel.place left  (${allowedPlaces})
  screen-feedback reload
      The page has a newer version now. The person is asked to load it, or it loads by itself (setting
      "reload"), but never while they write. Needless when the page takes your changes over by itself.
  screen-feedback export --output <new folder>
      Writes the history, all that was sent and all replies, with the files. What is not sent yet is
      not in it.
  screen-feedback import <folder>
      Adds an exported history to this one. What is known already is not added again. A copy that a
      person saved in the panel is such a folder in a zip file: unpack it first.
  screen-feedback clear
      Deletes the history. Export it first if anybody may need it. Refused while the person has words
      for it that are not sent, or you have not read all.
  screen-feedback close
      Ends the session and its window. What was said stays.

The usual order: open, listen, ack, reply c1 in-progress "Reading the styles", change the page,
reload, reply c1 done, listen again. The person sees each step, and after ${patienceMinutes} minutes without one that you
are not responding. When you show no progress and do not listen, they see that you are offline.
Each answer is one line of JSON. "next" in it is the command that is useful now, ready to run.
The session belongs to the working copy that you stand in; --store <folder> names another one.
It ends one minute after its last page was closed.
Exit codes: 0 done, 1 refused, 2 wrong request, 3 something is missing on this computer.`;

class WrongRequest extends Error {}

function readArguments() {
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
type Options = ReturnType<typeof readArguments>["values"];

function urlOf(given: string): string {
  const file = resolve(callerFolder, given);
  if (existsSync(file)) {
    return pathToFileURL(file).href;
  }
  const url = URL.canParse(given) ? new URL(given) : undefined;
  if (url && ["http:", "https:", "file:"].includes(url.protocol)) {
    return url.href;
  }
  throw new WrongRequest(`"${given}" is no file, and no URL such as http://localhost:5173.`);
}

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

function requestIdOf(given: string | undefined): string {
  const id = required(given, "Say which request: withdraw <id of the request>.");
  if (isIdOfRequest(id)) {
    return id;
  }
  throw new WrongRequest(`A request is called by its id, as in its file, not "${id}".`);
}

function required(value: string | undefined, message: string): string {
  if (!value) {
    throw new WrongRequest(message);
  }
  return value;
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

const readFrom = async (from: string): Promise<string> =>
  from === "-" ? text(process.stdin) : readFileSync(resolve(callerFolder, from), "utf8");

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

function setOf(name: string | undefined, text: string | undefined, layer = "user"): Request {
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

async function calloutsRequest(source: string | undefined, page?: string): Promise<Request> {
  const from = required(source, `Say which file, or - for what you pipe in: [${exampleOfCallout}]`);
  return {
    word: "callouts",
    callouts: readCallouts(await readFrom(from)),
    ...(page && { page: urlOf(page) }),
  };
}
async function feedbackRequest(source: string | undefined, page?: string): Promise<Request> {
  const from = required(source, `Say which file, or - for what you pipe in. ${whereExamplesAre}`);
  return {
    word: "request",
    request: readRequest(await readFrom(from)),
    ...(page && { page: urlOf(page) }),
  };
}
const folderOf = (given: string | undefined, orElse: string): string =>
  resolve(callerFolder, required(given, orElse));

interface Command {
  readonly most: number;
  readonly parse: (given: readonly string[], options: Options) => Request | Promise<Request>;
}
const commands: Readonly<Record<Request["word"], Command>> = {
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
  callouts: { most: 1, parse: ([source], { page }) => calloutsRequest(source, page) },
  request: { most: 1, parse: ([source], { page }) => feedbackRequest(source, page) },
  withdraw: {
    most: 1,
    parse: ([request]) => ({ word: "withdraw", request: requestIdOf(request) }),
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
  reload: { most: 0, parse: () => ({ word: "reload" }) },
  clear: { most: 0, parse: () => ({ word: "clear" }) },
  close: { most: 0, parse: () => ({ word: "close" }) },
};
const isCommand = (word: string): word is Request["word"] => Object.hasOwn(commands, word);

async function requestOf(words: readonly string[], options: Options): Promise<Request> {
  const [word = "", ...given] = words;
  if (!isCommand(word)) {
    throw new WrongRequest(`There is no "${word}". Run: screen-feedback --help`);
  }
  const { most, parse } = commands[word];
  if (given.length > most) {
    throw new WrongRequest(`"${given[most]}" is too much for "${word}". Put words in quotes.`);
  }
  return parse(given, options);
}

async function run(store: Store, request: Request): Promise<Response> {
  const response = await callProcess(store, request);
  if (typeof response === "object") {
    return response;
  }
  if (request.word === "open") {
    makeStore(store, callerFolder);
    if ((await startProcess(store)) === "taken") {
      return refusal("Another command is opening this session right now. Run the same again.");
    }
    const first = await callProcess(store, request);
    return typeof first === "object"
      ? first
      : refusal("The session ended at once. Run the same again.");
  }
  if (request.word === "settings" || request.word === "set") {
    return answerSettings(openSettings(settingsFiles(workingCopyOf(store, callerFolder))), request);
  }
  if (response === "died") {
    return refusal(
      "The session was stopped from outside, perhaps with the command that opened it. What was stored is safe. Words that the person wrote since then are still on the page if its browser is open: open the same page again, and they are taken over. Keep that command running if your sandbox ends what it started.",
      undefined,
      exitCodes.missingHere,
    );
  }
  const elsewhere = await openSessions();
  return {
    exitCode: exitCodes.refused,
    answer: { refused: "No session is open here. Open a page first.", openElsewhere: elsewhere },
  };
}

async function openSessions(): Promise<{ folder: string; store: string }[]> {
  const asked = knownStores().map(async ({ store, about }) => {
    const isOpen = typeof (await callProcess(store, { word: "comments" })) === "object";
    return isOpen ? [{ folder: about, store: store.folder }] : [];
  });
  return (await Promise.all(asked)).flat();
}

const quoted = (word: string): string =>
  /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;
const commandOf = (store: Store, words: readonly string[]): string =>
  ["node", import.meta.filename, ...words, "--store", store.folder].map(quoted).join(" ");

async function main(): Promise<number> {
  const { values: options, positionals } = readArguments();
  if (options.help || positionals.length === 0) {
    process.stdout.write(`${help}\n`);
    return options.help ? exitCodes.done : exitCodes.wrongRequest;
  }
  const request = await requestOf(positionals, options);
  const store = options.store
    ? storeIn(resolve(callerFolder, options.store))
    : findStore(callerFolder);
  const { exitCode, answer, next } = await run(store, request);
  const told = {
    ...answer,
    ...("batches" in answer && {
      askBack: commandOf(store, ["reply", "<comment>", "question", "What did you expect?"]),
    }),
    store: store.folder,
    ...(next && { next: commandOf(store, next) }),
  };
  process.stdout.write(`${JSON.stringify(told)}\n`);
  return exitCode;
}

try {
  process.exitCode = await main();
} catch (error) {
  const { message } = error as Error;
  process.stdout.write(`${JSON.stringify({ refused: message })}\n`);
  process.exitCode =
    error instanceof WrongRequest || error instanceof NotReadable
      ? exitCodes.wrongRequest
      : exitCodes.refused;
}
