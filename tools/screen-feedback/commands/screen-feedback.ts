import { resolve } from "node:path";

import { ignoreClosedPipe } from "@melodic-software/command-runtime/ignore-closed-pipe.ts";

import { settingsInUse } from "../browser/settings-in-use.ts";
import { slicesWithAgent } from "../browser/slices.ts";
import { WrongRequest } from "../core/mistake.ts";
import { openSettings } from "../core/open-settings.ts";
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
import { helpWith } from "../node/for-agent/help.ts";
import { readArguments, requestOf } from "../node/read-request.ts";
import type { Request } from "../node/requests.ts";
import { exitCodes, type Response, refusal } from "../node/responses.ts";
import { settingsFiles } from "../node/settings-files.ts";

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
    const settings = openSettings(settingsFiles(workingCopyOf(store, callerFolder)));
    return answerSettings(settings, request, settingsInUse(slicesWithAgent));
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
    answer: {
      refused:
        "No session is open here. Open a page first, or load one that brings the tool along: --help says how.",
      openElsewhere: elsewhere,
    },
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
    process.stdout.write(`${helpWith(slicesWithAgent)}\n`);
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

ignoreClosedPipe();
try {
  process.exitCode = await main();
} catch (error) {
  const { message } = error as Error;
  process.stdout.write(`${JSON.stringify({ refused: message })}\n`);
  process.exitCode = error instanceof WrongRequest ? exitCodes.wrongRequest : exitCodes.refused;
}
