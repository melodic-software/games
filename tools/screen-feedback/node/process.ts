import { once } from "node:events";
import { createReadStream, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { json } from "node:stream/consumers";

import { minuteMilliseconds } from "../core/agent-now.ts";
import type { NewAgentReply, Some } from "../core/annotation.ts";
import { letterOf, type NewCallout } from "../core/callout.ts";
import type { AgentSession } from "../core/contracts.ts";
import type { FeedbackRequest, Step } from "../core/generated/feedback-request.ts";
import { type OpenSettings, openSettings } from "../core/open-settings.ts";
import { type PartForAgent, partsForAgent } from "../core/parts-for-agent.ts";
import { Refused } from "../core/refused.ts";
import { type Selectors, selectorsIn, type WrittenPlace } from "../core/selectors.ts";
import { openSession } from "../core/session.ts";
import { withoutSecrets } from "../core/url.ts";
import type { Described } from "../core/wire.ts";
import { answerSettings } from "./answer-settings.ts";
import { type Store, storeIn, workingCopyOf } from "./find-store.ts";
import { folderStorage, StoreInUse } from "./folder-storage.ts";
import { explain, type Failed, whyNotOpen } from "./for-agent/explain.ts";
import { forAgent } from "./for-agent/for-agent.ts";
import { hints, nextOf } from "./for-agent/hints.ts";
import { filesOfLog, NotUsable, readLog, writeLog } from "./log-file.ts";
import { ordinaryTabs } from "./ordinary-tabs.ts";
import { programHasChanged } from "./program.ts";
import type { WrittenCallout } from "./read-callouts.ts";
import { exitCodes, type Request, type Response, refusal, type Said } from "./requests.ts";
import { type Build, buildAtEachSave } from "./scripts.ts";
import { settingsFiles } from "./settings-files.ts";
import { windowOfPerson } from "./window.ts";

const secondMilliseconds = 1000;
const patienceMilliseconds = 2000;

export type Started = "ready" | "taken";

export async function runProcess(
  store: Store,
  {
    started,
    idle = minuteMilliseconds,
    build = buildAtEachSave,
    parts = partsForAgent,
  }: { started?: () => void; idle?: number; build?: Build; parts?: readonly PartForAgent[] } = {},
): Promise<void> {
  const ended = new AbortController();
  await using cleanUp = new AsyncDisposableStack();
  const { log: events, socket, folder } = store;
  const storage = cleanUp.use(folderStorage(events));
  const files = settingsFiles(workingCopyOf(store, folder));
  const settings = openSettings(files);
  files.watch(settings.readAgain, cleanUp);
  const { openTab, agent } = await openSession(storage, settings);

  let timer: NodeJS.Timeout | undefined;
  let tabsInWindow = 0;
  function changed(): void {
    clearTimeout(timer);
    const isNoneOpen = tabsInWindow + ordinary.count() === 0;
    timer = isNoneOpen ? setTimeout(() => ended.abort(whyEnded.noPage), idle) : undefined;
  }
  cleanUp.defer(() => clearTimeout(timer));
  const ordinary = ordinaryTabs({ openTab: () => openTab(ended.signal), changed });
  const window = windowOfPerson({
    build,
    openTab,
    changed(tabs) {
      tabsInWindow = tabs;
      changed();
    },
  });
  cleanUp.defer(() => window.close());
  await window.ready;

  const handle = handlerOf({ agent, settings, window, ordinary, ended, storage, parts });
  const server = createServer((request, response) => void serve(handle, request, response));
  server.on("upgrade", ordinary.join);
  rmSync(socket, { force: true });
  server.listen(socket);
  await once(server, "listening");
  cleanUp.defer(async () => {
    server.close();
    ordinary.close();
    server.closeIdleConnections();
    await once(server, "close");
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    const end = (): void => ended.abort(whyEnded.stopped);
    process.once(signal, end);
    cleanUp.defer(() => void process.off(signal, end));
  }
  changed();
  started?.();
  if (!ended.signal.aborted) {
    await once(ended.signal, "abort");
  }
}

class NoPage extends Error {}

type Handle = (request: Request, gone: AbortSignal) => Promise<Response>;

async function serve(
  handle: Handle,
  incoming: IncomingMessage,
  outgoing: ServerResponse,
): Promise<void> {
  const gone = new AbortController();
  outgoing.once("close", () => gone.abort());
  let response: Response;
  try {
    response = await handle((await json(incoming)) as Request, gone.signal);
  } catch (error) {
    response = refusal((error as Error).message);
  }
  outgoing.setHeader("connection", "close");
  outgoing.end(JSON.stringify(response));
}

interface Parts {
  readonly agent: AgentSession;
  readonly settings: OpenSettings;
  readonly window: ReturnType<typeof windowOfPerson>;
  readonly ordinary: Pick<ReturnType<typeof ordinaryTabs>, "url" | "isAt">;
  readonly ended: AbortController;
  readonly storage: Pick<ReturnType<typeof folderStorage>, "keepFile" | "pathOf">;
  readonly parts: readonly PartForAgent[];
}
const partNeededBy: Readonly<Partial<Record<Request["word"], PartForAgent>>> = {
  request: "request",
  withdraw: "request",
  callouts: "callouts",
};
interface PageFor {
  readonly url: string;
  readonly isOpen: boolean;
  readonly canLookIn: boolean;
}
const isFromOutside = (told: unknown): boolean => typeof told === "object" && told !== null;
function done(answer: Response["answer"], ...next: readonly string[]): Response {
  const { note, ...told } = answer;
  const notes = [note, Object.values(told).flat().some(isFromOutside) && hints.texts].filter(
    Boolean,
  );
  return {
    exitCode: exitCodes.done,
    answer: { ...told, ...(notes.length > 0 && { note: notes.join(" ") }) },
    ...(next.length > 0 && { next }),
  };
}
const placesNow = (steps: readonly Step[]): { step: string; target: WrittenPlace }[] => {
  const elsewhere = steps.findIndex(({ page }) => page !== undefined);
  return steps
    .slice(0, elsewhere === -1 ? steps.length : elsewhere)
    .flatMap(({ id, target }) => (target ? [{ step: id, target }] : []));
};

const whyEnded = {
  noPage: "No page was open any more.",
  closed: "The session was closed.",
  stopped: "The session was stopped from outside.",
} as const;

function handlerOf({ agent, settings, window, ordinary, ended, storage, parts }: Parts): Handle {
  const { pathOf } = storage;
  const urlNow = (): string | undefined => window.url() ?? ordinary.url();
  const now = async () => {
    const read = await agent.read();
    const { unsentCount, unsentSince } = read;
    const notSent = { unsentCount, ...(unsentSince !== undefined && { unsentSince }) };
    return { ...read, notSent, tell: forAgent(read, pathOf) };
  };

  async function open(url: string, attach?: string): Promise<Response> {
    agent.opens();
    const { unsentCount, notSent, isEditorOpen, tell } = await now();
    const shown = window.url();
    if (attach !== undefined && !window.canAttach(attach)) {
      return refusal(
        "A window is open already, so --attach is not possible. Close the session first, or open the page without --attach.",
        ["close"],
      );
    }
    if (shown !== undefined && !window.isAt(url) && (unsentCount > 0 || isEditorOpen)) {
      return refusal(
        `The person is writing on ${withoutSecrets(shown)}. The page stays until they have sent it. Listen for it, then open the next page.`,
        ["listen"],
      );
    }
    const { wasOpen, name: browser } = await window.show(url, attach);
    const note = wasOpen && { note: hints.openAlready };
    const page = withoutSecrets(url);
    const unfinished = tell.unfinished();
    return done({ page, browser, ...notSent, unfinished, ...note, ...toolNow() }, ...nextOf(tell));
  }
  const toolNow = () => ({
    ...(window.problemOfTool() && { problem: window.problemOfTool() }),
    ...(window.isLate() && { limit: hints.pageWasFirst }),
    ...(programHasChanged() && { update: hints.toolHasChanged }),
  });

  async function listen(seconds: number | undefined, gone: AbortSignal): Promise<Response> {
    const limit = seconds === undefined ? [] : [AbortSignal.timeout(seconds * secondMilliseconds)];
    const heard = await agent.listen(AbortSignal.any([gone, ended.signal, ...limit]));
    if (heard.type === "replaced") {
      return done({ replaced: true, note: hints.listensElsewhere });
    }
    if (heard.type === "stopped" && ended.signal.aborted) {
      const note = `${ended.signal.reason} ${hints.ended}`;
      return done({ ended: true, note });
    }
    const { notSent, tell } = await now();
    if (heard.type === "stopped") {
      const unfinished = tell.unfinished();
      return done({ waiting: true, ...notSent, unfinished, ...toolNow() }, ...nextOf(tell));
    }
    const batches = tell.batches(heard.batches);
    const unfinished = tell.unfinished();
    return done({ batches, ...notSent, unfinished, ...toolNow() }, "ack", heard.batches[0].id);
  }

  async function acknowledge(batch: string): Promise<Response> {
    await agent.acknowledge(batch);
    const { tell } = await now();
    const comments = tell.commentsOf(batch);
    return done({ acknowledged: batch, comments, note: hints.steps }, ...nextOf(tell));
  }

  async function progress(text: string): Promise<Response> {
    await agent.tellProgress(text);
    const { tell } = await now();
    return done({ shown: text, unfinished: tell.unfinished(), ...toolNow() }, ...nextOf(tell));
  }

  async function reply(said: Some<Said>): Promise<Response> {
    const { idOf } = (await now()).tell;
    const unknown = said.find(({ comment }) => idOf(comment) === undefined);
    if (unknown) {
      return refusal(`There is no comment or request ${unknown.comment}. Nothing was stored.`, [
        "comments",
      ]);
    }
    const replies = said.map(
      (given): NewAgentReply => ({ ...given, comment: idOf(given.comment) ?? "" }),
    );
    await agent.reply(replies as Some<NewAgentReply>);
    const { tell } = await now();
    return done(
      {
        replied: said.map(({ comment }) => comment),
        unfinished: tell.unfinished(),
        ...(urlNow() === undefined && { note: hints.noPage }),
        ...toolNow(),
      },
      ...nextOf(tell),
    );
  }

  function pageFor(wanted = urlNow()): PageFor {
    if (wanted === undefined) {
      throw new NoPage();
    }
    const canLookIn = wanted === window.url() || window.isAt(wanted);
    const url = canLookIn ? (window.url() ?? wanted) : wanted;
    return { url, canLookIn, isOpen: canLookIn || ordinary.isAt(wanted) };
  }
  async function framesOf(
    written: readonly WrittenCallout[],
    canLookIn: boolean,
  ): Promise<{ frames: NewCallout["within"][] } | { unknownFrame: string }> {
    const frames: NewCallout["within"][] = [];
    for (const { frame } of written) {
      const within = frame !== undefined && canLookIn ? await window.frameAt(frame) : undefined;
      if (frame !== undefined && !within) {
        return { unknownFrame: frame };
      }
      frames.push(within);
    }
    return { frames };
  }
  async function thingsOf(written: readonly WrittenPlace[]): Promise<Described> {
    const found: (Selectors | null)[] = written.map(() => null);
    const inFrames = Map.groupBy(written.entries(), ([, { frame }]) => frame);
    await Promise.all(
      [...inFrames].map(async ([frame, all]) => {
        const selectors = all.map(([, one]) => selectorsIn(one));
        const lookup = { frame, patience: patienceMilliseconds };
        const described = await window.thingsAt(selectors, lookup);
        all.forEach(([index], place) => {
          found[index] = described[place] ?? null;
        });
      }),
    );
    return found;
  }
  async function showRequest(request: FeedbackRequest, wanted?: string): Promise<Response> {
    const { url, canLookIn, isOpen } = pageFor(wanted);
    const page = withoutSecrets(url);
    await agent.request(page, request);
    const pointing = placesNow(request.steps);
    const found = canLookIn ? await thingsOf(pointing.map(({ target }) => target)) : [];
    const notFound = pointing.filter((_, index) => found[index] === null);
    const isNotLookedFor = isOpen && !canLookIn && pointing.length > 0;
    return done(
      {
        page,
        request: request.id,
        ...(notFound.length > 0 && { notFound }),
        note: [
          isOpen ? hints.asked : hints.notShownYet,
          ...(isNotLookedFor ? [hints.cannotLook] : []),
          ...(notFound.length > 0 ? [hints.missingSteps] : []),
        ].join(" "),
        ...toolNow(),
      },
      "listen",
    );
  }
  async function withdraw(key: string): Promise<Response> {
    const { tell } = await now();
    const request = tell.request(key) ? tell.idOf(key) : undefined;
    if (request === undefined) {
      return refusal(`There is no request ${key}. Nothing was changed.`, ["comments"]);
    }
    await agent.withdraw(request);
    return done({ withdrawn: key, note: hints.withdrawn, ...toolNow() }, ...nextOf(tell));
  }
  async function calloutsOn(
    written: readonly WrittenCallout[],
    wanted?: string,
  ): Promise<Response> {
    const { url, canLookIn, isOpen } = pageFor(wanted);
    const framed = await framesOf(written, canLookIn);
    if ("unknownFrame" in framed) {
      return refusal(
        `The page that is shown has no frame "${framed.unknownFrame}". A callout in a frame needs its page open in the window of this tool. Nothing was stored.`,
        ["open", withoutSecrets(url)],
      );
    }
    const found = canLookIn ? await thingsOf(written) : [];
    const given = written.map((one, index): NewCallout => {
      const { selector: _path, quote: _quote, frame: _frame, ...said } = one;
      const within = framed.frames[index];
      const selectors = canLookIn ? found[index] : selectorsIn(one);
      return { ...said, ...(selectors && { selectors }), ...(within && { within }) };
    });
    await agent.showCallouts(withoutSecrets(url), given);
    const told = written.map(({ selector, quote, recommendation }, index) => ({
      callout: letterOf(index),
      kind: recommendation ? "recommendation" : "note",
      ...(selector !== undefined && { selector }),
      ...(quote !== undefined && { quote }),
    }));
    const notFound = canLookIn ? told.filter((_, index) => found[index] === null) : [];
    const { tell } = await now();
    return done(
      {
        page: withoutSecrets(url),
        callouts: told,
        ...(notFound.length > 0 && { notFound, note: hints.notFound }),
        ...(!canLookIn && { note: isOpen ? hints.cannotLook : hints.notLookedFor }),
        ...toolNow(),
      },
      ...nextOf(tell),
    );
  }

  async function comments(key: string | undefined): Promise<Response> {
    const { notSent, isEditorOpen, tell } = await now();
    if (key === undefined) {
      const page = urlNow();
      const requests = tell.requests();
      return done({
        page: page === undefined ? null : withoutSecrets(page),
        ...notSent,
        isEditorOpen,
        comments: tell.comments(),
        ...(requests.length > 0 && { requests }),
        ...(page === undefined && { note: hints.noPage }),
        ...toolNow(),
      });
    }
    const comment = tell.comment(key);
    const request = tell.request(key);
    if (!comment && !request) {
      return refusal(`There is no comment or request ${key}.`, ["comments"]);
    }
    return done(comment ? { comment } : { request });
  }

  async function reload(): Promise<Response> {
    if (urlNow() === undefined) {
      return refusal("No page is open, so the next one that you open is the newest.");
    }
    agent.tellNewVersion();
    const { isEditorOpen, tell } = await now();
    const isAtOnce = settings.now().now.reload === "auto";
    const note = isAtOnce ? hints.reloadsByItself : hints.reloadIsAsked;
    return done({ note, isEditorOpen, ...toolNow() }, ...nextOf(tell));
  }

  async function exportTo(folder: string): Promise<Response> {
    const { events, tell } = await now();
    writeLog(folder, events, pathOf);
    return done({ exported: folder, comments: tell.comments().length }, ...nextOf(tell));
  }
  async function importFrom(path: string): Promise<Response> {
    const events = readLog(path);
    for (const { id, name, path: from } of filesOfLog(path, events)) {
      if (pathOf(id) === undefined) {
        await storage.keepFile({ id, name, content: createReadStream(from) });
      }
    }
    const added = await agent.import(events);
    const { tell } = await now();
    const known = events.length - added;
    return done({ added, known, comments: tell.comments(), note: hints.imported }, ...nextOf(tell));
  }
  async function clear(): Promise<Response> {
    await agent.clear();
    const { unsentCount } = await now();
    return done({ cleared: true, unsentCount, note: hints.cleared }, "listen");
  }

  async function act(request: Request, gone: AbortSignal): Promise<Response> {
    switch (request.word) {
      case "open":
        return open(request.url, request.attach);
      case "listen":
        return listen(request.seconds, gone);
      case "ack":
        return acknowledge(request.batch);
      case "progress":
        return progress(request.text);
      case "reply":
        return reply(request.replies);
      case "callouts":
        return calloutsOn(request.callouts, request.page);
      case "request":
        return showRequest(request.request, request.page);
      case "withdraw":
        return withdraw(request.request);
      case "comments":
        return comments(request.comment);
      case "settings":
      case "set":
        return answerSettings(settings, request);
      case "reload":
        return reload();
      case "export":
        return exportTo(request.output);
      case "import":
        return importFrom(request.from);
      case "clear":
        return clear();
      case "close": {
        const { unsentCount } = await agent.read();
        ended.abort(whyEnded.closed);
        return done({ closed: true, unsentCount });
      }
    }
  }

  function refusalWithoutPart({ word }: Request): Response | undefined {
    const part = partNeededBy[word];
    return part === undefined || parts.includes(part)
      ? undefined
      : refusal(`"${word}" is not possible here. ${hints.partIsMissing}`, ["comments"]);
  }

  return async (request, gone) => {
    try {
      return refusalWithoutPart(request) ?? (await act(request, gone));
    } catch (error) {
      if (error instanceof Refused) {
        return explain(error, (await now()).tell.keyOf);
      }
      if (error instanceof NoPage) {
        return refusal("No page is open. Open it first, or name it with --page.", ["comments"]);
      }
      if (error instanceof NotUsable) {
        return refusal(error.message);
      }
      if (request.word === "open") {
        return whyNotOpen(error as Failed, request);
      }
      throw error;
    }
  };
}

if (import.meta.main) {
  const tell = (started: Started): void => {
    process.send?.(started);
    process.disconnect?.();
  };
  try {
    await runProcess(storeIn(process.argv[2] ?? ""), { started: () => tell("ready") });
  } catch (error) {
    if (!(error instanceof StoreInUse)) {
      throw error;
    }
    tell("taken");
  }
  process.exit();
}
