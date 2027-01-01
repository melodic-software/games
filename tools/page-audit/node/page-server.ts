import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { constants } from "node:os";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { setTimeout as pause } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";

import { exitCodeAfter, wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";
import {
  makeSweptFolder,
  type SweptFolder,
} from "@melodic-software/browser-launcher/temporary-folder.ts";

export const secondMilliseconds = 1000;
const askedEveryMilliseconds = 50;
const rememberedCharacters = 1_000;
const patienceForLastWordsMilliseconds = 2_000;

const pathThatNoShellExecutes = /^[\p{L}\p{M}\p{N} _./@%+=:,-]+$/u;
const piecesOfCommand = /\\.|"(?:\\.|[^"\\])*"|'[^']*'|\{data\}/gs;

const endGroupWhenInputCloses = "{ cat <&3; kill -s KILL 0; } >/dev/null 2>&1 & exec 3<&-";

/** Then each size needs a server of its own, or it would see what another one saved. */
export const savesOnServer = (serve: string | undefined): boolean =>
  serve?.includes("{data}") ?? false;

/** The rules about --serve that a JSON Schema cannot express. */
export function refuseWithoutPort(url: string, serve: string | undefined): void {
  if (serve !== undefined && !(serve.includes("{port}") && url.includes("{port}"))) {
    throw wrongRequest(
      "With --serve, write {port} in the command and in --url. Capture finds a free port for each server.",
    );
  }
  if (serve === undefined && url.includes("{port}")) {
    throw wrongRequest("{port} in --url needs --serve, the command that starts the server.");
  }
}

async function makeFolderForCommand(): Promise<SweptFolder> {
  const saved = makeSweptFolder("capture-data-");
  if (!pathThatNoShellExecutes.test(saved.folder)) {
    await saved.remove();
    throw wrongRequest(
      `With {data}, the path of the temporary folder becomes part of a shell command, so it may have only letters, digits, spaces and _ . / @ % + = : , - in it. Set TMPDIR to another folder than ${dirname(saved.folder)}`,
    );
  }
  return saved;
}

function placesOf(url: string): string[] {
  const place = URL.parse(url);
  if (!place?.hostname.endsWith(".localhost")) {
    return [url];
  }
  place.hostname = "127.0.0.1";
  return [url, place.href];
}

export async function answers(url: string, signal: AbortSignal): Promise<boolean> {
  const found = new AbortController();
  const ask = async (place: string): Promise<void> => {
    const { body } = await fetch(place, {
      signal: AbortSignal.any([signal, found.signal]),
      redirect: "manual",
    });
    await body?.cancel();
  };
  try {
    await Promise.any(placesOf(url).map(ask));
    return true;
  } catch {
    return false;
  } finally {
    found.abort();
  }
}

/** A program that serves a page is often started at the same moment as this one. */
export async function waitForAnswer(url: string, signal: AbortSignal): Promise<boolean> {
  while (!signal.aborted) {
    if (await answers(url, signal)) {
      return true;
    }
    await pause(askedEveryMilliseconds);
  }
  return false;
}

const firstPort = 20_000;
const firstPortGivenByLinux = 32_768;
let nextPort = randomInt(firstPort, firstPortGivenByLinux);

async function findPortNotGivenByLinux(): Promise<number> {
  const port = nextPort;
  nextPort = port + 1 < firstPortGivenByLinux ? port + 1 : firstPort;
  const probe = createServer();
  try {
    await once(probe.listen(port), "listening");
    return port;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") {
      throw error;
    }
  } finally {
    probe.close();
  }
  return findPortNotGivenByLinux();
}

export interface PageServer extends AsyncDisposable {
  /** The address with the port of this server. */
  readonly url: string;
  readonly waitUntilReady: () => Promise<boolean>;
  /**
   * Undefined if it answered, and then stayed or ended as planned. Await it before the server is
   * disposed of, because the last words of a server can arrive shortly after its end.
   */
  readonly describeProblem: () => Promise<string | undefined>;
  /** The port differs each time, and would make one error look like several. */
  readonly withoutPort: (error: string) => string;
}

interface End {
  readonly how: string;
  readonly planned: boolean;
}

function describeEnd(code: number | null, signal: NodeJS.Signals | null): End {
  const signals = Object.keys(constants.signals) as NodeJS.Signals[];
  const by = signal ?? signals.find((one) => code === exitCodeAfter(one));
  return { how: by ? `by ${by}` : `with exit code ${code}`, planned: code === 0 };
}

async function waitForLastWords(streams: readonly Readable[]): Promise<void> {
  const signal = AbortSignal.timeout(patienceForLastWordsMilliseconds);
  await Promise.allSettled(streams.map((stream) => finished(stream, { signal })));
}

interface Given {
  readonly url: string;
  readonly serve: string;
  readonly patienceMilliseconds: number;
  readonly startsIn?: string | undefined;
}

export async function startServer(
  { url, serve, patienceMilliseconds, startsIn }: Given,
  cleanUp: AsyncDisposableStack,
): Promise<PageServer> {
  const port = String(await findPortNotGivenByLinux());
  let stop = async () => {};
  cleanUp.defer(() => stop());

  const saved = savesOnServer(serve) ? await makeFolderForCommand() : undefined;
  const command = serve
    .replaceAll("{port}", port)
    .replaceAll(piecesOfCommand, (part) => (part === "{data}" ? '"{data}"' : part))
    .replaceAll("{data}", saved?.folder ?? "");
  const child = spawn("sh", ["-c", `${endGroupWhenInputCloses}\n${command}`], {
    cwd: startsIn,
    detached: true,
    stdio: ["ignore", "pipe", "pipe", "pipe"],
  });
  let output = "";
  const streams = [child.stdout, child.stderr].filter((stream) => stream instanceof Readable);
  for (const stream of streams) {
    stream.on("data", (text) => {
      output = `${output}${text}`.slice(-rememberedCharacters);
    });
  }
  let end: End | undefined;
  let lastWords: Promise<void> | undefined;
  const ended = new AbortController();
  const ending = once(child, "exit")
    .then(
      ([code, signal]) => describeEnd(code, signal),
      ({ message }: Error) => ({ how: `before it began: ${message}`, planned: false }),
    )
    .then((how) => {
      end = how;
      lastWords = waitForLastWords(streams);
      ended.abort();
    });
  stop = async () => {
    for (const pipe of child.stdio ?? []) {
      pipe?.destroy();
    }
    await ending;
    await saved?.remove();
  };

  const ownUrl = url.replaceAll("{port}", port);
  let isReady = false;
  const describeProblem = async () => {
    if (isReady && (!end || end.planned)) {
      return;
    }
    await lastWords;
    const what = end
      ? `ended ${end.how} ${isReady ? "during the capture" : "before it answered"}`
      : `did not answer at ${url} within ${patienceMilliseconds / secondMilliseconds} seconds`;
    return `The server ${what}. It said: ${stripVTControlCharacters(output).trim() || "nothing"}`;
  };
  return {
    url: ownUrl,
    waitUntilReady: async () => {
      const patience = AbortSignal.timeout(patienceMilliseconds);
      const hasAnswered = await waitForAnswer(ownUrl, AbortSignal.any([patience, ended.signal]));
      isReady = hasAnswered && !end;
      return isReady;
    },
    describeProblem,
    withoutPort: (error) => error.replaceAll(`:${port}`, ":{port}"),
    [Symbol.asyncDispose]: () => stop().catch(() => undefined),
  };
}
