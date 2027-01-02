import { once } from "node:events";
import { createReadStream, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { json } from "node:stream/consumers";

import { settingsInUse } from "../browser/settings-in-use.ts";
import type { Slice } from "../browser/slice.ts";
import { slicesWithAgent } from "../browser/slices.ts";
import { minuteMilliseconds } from "../core/agent-now.ts";
import type { NewAgentReply, Some } from "../core/annotation.ts";
import type { Seen } from "../core/contracts.ts";
import { openSettings } from "../core/open-settings.ts";
import { Refused } from "../core/refused.ts";
import { openSession } from "../core/session.ts";
import { whenEnded } from "../core/tab.ts";
import { withoutSecrets } from "../core/url.ts";
import { answerSettings } from "./answer-settings.ts";
import { type Store, storeIn, workingCopyOf } from "./find-store.ts";
import { folderStorage, StoreInUse } from "./folder-storage.ts";
import { explain, whyNotOpen } from "./for-agent/explain.ts";
import { forAgent } from "./for-agent/for-agent.ts";
import { hints, nextOf } from "./for-agent/hints.ts";
import { filesOfLog, NotUsable, readLog, writeLog } from "./log-file.ts";
import { ordinaryTabs } from "./ordinary-tabs.ts";
import { NoPage } from "./places-on-page.ts";
import { programHasChanged } from "./program.ts";
import type { Request, Said } from "./requests.ts";
import { done, type Failed, type Response, type ResponseLine, refusal } from "./responses.ts";
import { type Build, buildAtEachSave } from "./scripts.ts";
import { settingsFiles } from "./settings-files.ts";
import type { SessionForCommand } from "./slice-command.ts";
import { commandsWith } from "./slices.ts";
import { headedBrowserWindow } from "./window.ts";

const secondMilliseconds = 1000;

export type Started = "ready" | "taken";

export async function runProcess(
  store: Store,
  {
    started,
    idle = minuteMilliseconds,
    build = buildAtEachSave,
    slices = slicesWithAgent,
  }: { started?: () => void; idle?: number; build?: Build; slices?: readonly Slice[] } = {},
): Promise<void> {
  const ended = new AbortController();
  await using cleanUp = new AsyncDisposableStack();
  const { log: events, socket, folder } = store;
  const storage = cleanUp.use(folderStorage(events));
  const files = settingsFiles(workingCopyOf(store, folder));
  const settings = openSettings(files);
  files.watch(settings.readAgain, cleanUp);
  const { openTab, agentNamed, watch } = await openSession(storage, settings);

  let timer: NodeJS.Timeout | undefined;
  let tabsInWindow = 0;
  function changed(): void {
    clearTimeout(timer);
    const isNoneOpen = tabsInWindow + ordinary.count() === 0;
    timer = isNoneOpen ? setTimeout(() => ended.abort(whyEnded.noPage), idle) : undefined;
  }
  cleanUp.defer(() => clearTimeout(timer));
  const ordinary = ordinaryTabs({ openTab: () => openTab(ended.signal), changed });
  const window = headedBrowserWindow({
    build,
    openTab,
    changed(tabs) {
      tabsInWindow = tabs;
      changed();
    },
  });
  cleanUp.defer(() => window.close());
  await window.ready;

  const parts = { watch, settings, window, ordinary, slices, ended, storage };
  const handle: Handle = (request, ...call) =>
    handlerOf({ ...parts, name: request.agent, agent: agentNamed(request.agent) })(
      request,
      ...call,
    );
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

type Call = readonly [gone: AbortSignal, show: (seen: Seen) => void];
type Handle = (request: Request, ...call: Call) => Promise<Response>;

async function serve(
  handle: Handle,
  incoming: IncomingMessage,
  outgoing: ServerResponse,
): Promise<void> {
  const gone = new AbortController();
  outgoing.once("close", () => gone.abort());
  outgoing.setHeader("connection", "close");
  const tell = (line: ResponseLine): void => void outgoing.write(`${JSON.stringify(line)}\n`);
  let response: Response;
  try {
    const request = (await json(incoming)) as Request;
    response = await handle(request, gone.signal, (seen) => tell({ seen }));
  } catch (error) {
    response = refusal((error as Error).message);
  }
  tell(response);
  outgoing.end();
}

interface Parts
  extends Pick<SessionForCommand, "agent" | "settings" | "window" | "ordinary">,
    Pick<Awaited<ReturnType<typeof openSession>>, "watch"> {
  readonly name: string | undefined;
  readonly slices: readonly Slice[];
  readonly ended: AbortController;
  readonly storage: Pick<ReturnType<typeof folderStorage>, "keepFile" | "pathOf">;
}
const whyEnded = {
  noPage: "No page was open any more.",
  closed: "The session was closed.",
  stopped: "The session was stopped from outside.",
} as const;

function handlerOf(parts: Parts): Handle {
  const { agent, name, settings, window, ordinary, slices, ended, storage } = parts;
  const { pathOf } = storage;
  const urlNow = (): string | undefined => window.url() ?? ordinary.url();
  const now = async () => {
    const read = await agent.read();
    const { draftCount, draftsSince } = read;
    const drafts = { draftCount, ...(draftsSince !== undefined && { draftsSince }) };
    return { ...read, drafts, tell: forAgent(read, pathOf, name) };
  };

  async function open(url: string, attach?: string): Promise<Response> {
    agent.opens();
    const { draftCount, drafts, isEditorOpen, tell } = await now();
    const shown = window.url();
    if (attach !== undefined && !window.canAttach(attach)) {
      return refusal(
        "A window is open already, so --attach is not possible. Close the session first, or open the page without --attach.",
        ["close"],
      );
    }
    if (shown !== undefined && !window.isAt(url) && (draftCount > 0 || isEditorOpen)) {
      return refusal(
        `The person is writing on ${withoutSecrets(shown)}. The page stays until they have sent it. Listen for it, then open the next page.`,
        ["listen"],
      );
    }
    const { wasOpen, name: browser } = await window.show(url, attach);
    const note = wasOpen && { note: hints.openAlready };
    const page = withoutSecrets(url);
    const unfinished = tell.unfinished();
    return done({ page, browser, ...drafts, unfinished, ...note, ...toolNow() }, ...nextOf(tell));
  }
  const toolNow = () => ({
    ...(window.problemOfTool() && { problem: window.problemOfTool() }),
    ...(window.isLate() && { limit: hints.pageWasFirst }),
    ...(programHasChanged() && { update: hints.toolHasChanged }),
  });

  const session: SessionForCommand = { ...parts, urlNow, now, toolNow };

  const toldEnd = (): Response =>
    done({ ended: true, note: `${ended.signal.reason} ${hints.ended}` });
  async function watch(gone: AbortSignal, show: (seen: Seen) => void): Promise<Response> {
    const over = AbortSignal.any([gone, ended.signal]);
    parts.watch(show, over);
    await new Promise<void>((resolve) => whenEnded(over, resolve));
    return toldEnd();
  }
  async function listen(seconds: number | undefined, gone: AbortSignal): Promise<Response> {
    const limit = seconds === undefined ? [] : [AbortSignal.timeout(seconds * secondMilliseconds)];
    const heard = await agent.listen(AbortSignal.any([gone, ended.signal, ...limit]));
    if (heard.type === "replaced") {
      return done({ replaced: true, note: hints.listensElsewhere });
    }
    if (heard.type === "stopped" && ended.signal.aborted) {
      return toldEnd();
    }
    const { drafts, tell } = await now();
    if (heard.type === "stopped") {
      const unfinished = tell.unfinished();
      return done({ waiting: true, ...drafts, unfinished, ...toolNow() }, ...nextOf(tell));
    }
    const batches = tell.batches(heard.batches);
    const unfinished = tell.unfinished();
    return done({ batches, ...drafts, unfinished, ...toolNow() }, "ack", heard.batches[0].id);
  }

  async function acknowledge(batch: string): Promise<Response> {
    const isNew = agent.waiting().some(({ id }) => id === batch);
    await agent.acknowledge(batch);
    const { tell } = await now();
    const comments = tell.commentsOf(batch);
    const note = isNew ? hints.steps : hints.readBefore;
    return done({ acknowledged: batch, comments, note }, ...nextOf(tell));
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

  async function comments(key: string | undefined): Promise<Response> {
    const { drafts, isEditorOpen, tell } = await now();
    if (key === undefined) {
      const page = urlNow();
      const requests = tell.requests();
      return done({
        page: page === undefined ? null : withoutSecrets(page),
        ...drafts,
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
    const { draftCount } = await now();
    return done({ cleared: true, draftCount, note: hints.cleared }, "listen");
  }

  async function act(request: Request, ...[gone, show]: Call): Promise<Response> {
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
      case "comments":
        return comments(request.comment);
      case "settings":
      case "set":
        return answerSettings(settings, request, settingsInUse(slices));
      case "export":
        return exportTo(request.output);
      case "import":
        return importFrom(request.from);
      case "watch":
        return watch(gone, show);
      case "clear":
        return clear();
      case "close": {
        const { draftCount } = await agent.read();
        ended.abort(whyEnded.closed);
        return done({ closed: true, draftCount });
      }
      default:
        return (
          commandsWith(slices).get(request.word)?.run(request, session) ??
          refusal(`"${request.word}" is not possible here. ${hints.partIsMissing}`, ["comments"])
        );
    }
  }

  return async (request, ...call) => {
    try {
      return await act(request, ...call);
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
