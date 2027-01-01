import type { CDPSession, Frame, Page } from "playwright-core";

import { act as actForPerson, type Found, outcomeOf } from "../core/asked.ts";
import type { NewCallout } from "../core/callout.ts";
import type { Mark } from "../core/compose.ts";
import type { PersonSession } from "../core/contracts.ts";
import { type FrameHere, type FramesAround, outermost, type Placed } from "../core/frames.ts";
import { Refused } from "../core/refused.ts";
import type { Selectors } from "../core/selectors.ts";
import { withoutSecrets } from "../core/url.ts";
import {
  type Described,
  type FromDocument,
  type MadeHere,
  nameOfTool,
  nameOfVersion,
  type ToDocument,
} from "../core/wire.ts";
import { handOverClosedRoots } from "./closed-roots.ts";
import { type FrameTree, type Part, placedOnPage, scopeOf, whereFrom } from "./frames.ts";
import { type TypedWords, watchPage } from "./page-events.ts";
import { readFromPage } from "./page-file.ts";
import { openCamera } from "./picture.ts";
import { protocolOf, type Thrown } from "./protocol.ts";
import type { Scripts } from "./scripts.ts";

interface OpenDocument {
  readonly part: Part;
  readonly contextId: number;
  readonly frame: string;
  readonly end: AbortController;
}
type ToolInFrame = Omit<OpenDocument, "end">;
interface Given {
  readonly person: PersonSession;
  readonly typed: TypedWords;
  readonly used: () => void;
  readonly shown: (isLate: boolean) => void;
}
export interface Lookup {
  readonly frame: string | undefined;
  readonly patience: number;
}
export interface StoredByPage {
  readonly origin: string;
  readonly local: Readonly<Record<string, string>>;
  readonly session: Readonly<Record<string, string>>;
}
export interface TabOfPerson {
  renew(): Promise<void>;
  frameAt(selector: string): Promise<NewCallout["within"]>;
  thingsAt(all: readonly Selectors[], lookup: Lookup): Promise<Described>;
  picture(withMarks: boolean): Promise<Buffer>;
  storedHere(): Promise<StoredByPage | undefined>;
  leave(): Promise<void>;
}

interface Evaluated {
  readonly result?: { readonly value?: unknown; readonly objectId?: string };
  readonly exceptionDetails?: Thrown;
}

type Answered = Extract<
  FromDocument,
  { type: "read-file" | "picture" | "zoom" | "set" | "themes" }
>;

const nameOfWorld = "screen-feedback";
const readStored =
  "({ origin: location.origin, local: { ...localStorage }, session: { ...sessionStorage } })";
const addressOfVersion = new RegExp(`${nameOfVersion}(\\d+)`);
function versionThatThrew({ exception, url, stackTrace }: Thrown): number {
  const frames = stackTrace?.callFrames.map((one) => one.url) ?? [];
  return Number(addressOfVersion.exec([exception?.description, url, ...frames].join(" "))?.[1]);
}
const isFirstPush = (told: ToDocument): boolean =>
  told.type === "push" && told.push.type === "session-state";

type About = NonNullable<Mark["about"]>;
const isElsewhere = (about: About): about is Exclude<About, { type: "TextualBody" }> =>
  about.type === "SpecificResource";

export async function putToolInto(
  page: Page,
  scripts: Scripts,
  { person, typed, used, shown }: Given,
): Promise<TabOfPerson> {
  const { names } = scripts;
  const documents = new Set<OpenDocument>();
  const parts = new Map<Frame, Part>();
  const installed = new Map<Part, string>();
  const { tellHappened, isRecorded } = person;
  const events = watchPage(page, { tell: tellHappened, isRecorded, typed, typedNow });
  let arrival = Promise.withResolvers<void>();
  let hasLeft = false;

  const documentIn = (part: Part, contextId: number): OpenDocument | undefined =>
    [...documents].find((one) => one.part === part && one.contextId === contextId);
  function openDocument(part: Part, contextId: number): OpenDocument {
    const frame = part.tools.get(contextId) ?? part.root.id;
    const opened = { part, contextId, frame, end: new AbortController() };
    documents.add(opened);
    return opened;
  }
  function endTool(part: Part, contextId: number): void {
    const ended = documentIn(part, contextId);
    if (ended) {
      documents.delete(ended);
      ended.end.abort();
    }
  }
  function endDocument(part: Part, contextId: number): void {
    endTool(part, contextId);
    part.tools.delete(contextId);
  }
  function endAll(part: Part): void {
    for (const contextId of [...part.tools.keys()]) {
      endDocument(part, contextId);
    }
  }

  const isOutermost = (part: Part, frame: string | undefined): boolean =>
    part === parts.get(page.mainFrame()) && frame === part.root.id;
  function threw(part: Part, contextId: number | undefined, thrown: Thrown): void {
    if (contextId !== undefined && isOutermost(part, part.tools.get(contextId))) {
      const [what = ""] = (thrown.exception?.description ?? thrown.text).split("\n");
      scripts.threw(versionThatThrew(thrown), what);
    }
  }
  function run(
    { protocol }: Part,
    contextId: number,
    expression: string,
    answer: { readonly awaitPromise?: boolean; readonly returnByValue?: boolean } = {},
  ): Promise<Evaluated> {
    return protocol
      .send<Evaluated>("Runtime.evaluate", { expression, contextId, ...answer })
      .catch(() => ({}));
  }
  async function typedNow(): Promise<string[]> {
    const asked = [...parts.values()].flatMap((part) =>
      [...part.tools.keys()].map((contextId) =>
        run(part, contextId, `${nameOfTool}.typedNow()`, { returnByValue: true }),
      ),
    );
    return (await Promise.all(asked)).flatMap(({ result }) => (result?.value ?? []) as string[]);
  }
  async function tell({ part, contextId, frame }: OpenDocument, told: ToDocument): Promise<void> {
    const words = JSON.stringify(JSON.stringify(told));
    const { result, exceptionDetails } = await run(part, contextId, `${names.hear}(${words})`);
    if (exceptionDetails) {
      threw(part, contextId, exceptionDetails);
    } else if (isFirstPush(told) && isOutermost(part, frame)) {
      scripts.works(Number(result?.value));
    }
  }

  async function answer(from: OpenDocument, request: string, done: Promise<Found>): Promise<void> {
    const outcome = await outcomeOf(done, (error) => process.stderr.write(`${String(error)}\n`));
    void tell(from, { type: "outcome", request, outcome });
  }

  function tellFrame(to: OpenDocument, scope: FramesAround | undefined): void {
    if (scope) {
      void tell(to, { type: "frame", scope });
    }
  }
  async function findFrame(of: OpenDocument): Promise<void> {
    tellFrame(of, await scopeOf(of.part, of.frame).catch(() => undefined));
  }
  const placed = ({ part, frame }: OpenDocument, windowWidth: number): Promise<Placed> =>
    placedOnPage(part, frame, windowWidth).catch(() => outermost);
  async function passMark(from: OpenDocument, made: MadeHere): Promise<void> {
    const { mark, gesture, path, viewport: window } = made;
    const [scope, place] = await Promise.all([
      scopeOf(from.part, from.frame),
      placed(from, window.width),
    ]);
    tellFrame(from, scope);
    const around = scope && { scope };
    const { target, about } = mark;
    person.passMark({
      gesture,
      mark: {
        target: { ...target, ...around },
        ...(about && { about: isElsewhere(about) ? { ...about, ...around } : about }),
      },
      ...whereFrom(place, made),
      path,
      from: place,
      ...(scope && { frame: window }),
    });
  }

  const toolsNow = (): ToolInFrame[] =>
    [...parts.values()].flatMap((part) =>
      [...part.tools].map(([contextId, frame]) => ({ part, contextId, frame })),
    );
  function isEachReached(tools: readonly ToolInFrame[]): boolean {
    const withContent = page.frames().filter((frame) => frame.url() !== "");
    return new Set(tools.map(({ frame }) => frame)).size >= withContent.length;
  }
  async function askEach(tools: readonly ToolInFrame[], call: string): Promise<boolean> {
    const answers = await Promise.all(
      tools.map(({ part, contextId }) =>
        run(part, contextId, `${nameOfTool}.${call}`, { awaitPromise: true }),
      ),
    );
    return answers.every(({ result }) => result?.value === true);
  }
  async function hideFramesFirst(withMarks: boolean): Promise<boolean> {
    const tools = toolsNow();
    const isOfPage = ({ part, frame }: ToolInFrame): boolean => isOutermost(part, frame);
    const call = `hide(${withMarks})`;
    return (
      isEachReached(tools) &&
      (await askEach(
        tools.filter((one) => !isOfPage(one)),
        call,
      )) &&
      askEach(tools.filter(isOfPage), call)
    );
  }
  const camera = openCamera({
    async findClosedRoots() {
      const handedOver = await Promise.allSettled([...parts.values()].map(handOverClosedRoots));
      return handedOver.every(({ status }) => status === "fulfilled");
    },
    hide: hideFramesFirst,
    async show() {
      const tools = toolsNow();
      const isShown = await askEach(tools, "show()");
      return isShown && isEachReached(tools);
    },
  });
  async function find(from: OpenDocument, asked: FromDocument): Promise<Found> {
    switch (asked.type) {
      case "picture":
        return { content: await camera.take(from.part.protocol, asked.withMarks) };
      case "zoom": {
        const { cssVisualViewport: seen } = await from.part.protocol.send<{
          cssVisualViewport: { zoom?: number };
        }>("Page.getLayoutMetrics");
        return seen.zoom === undefined ? {} : { content: String(Math.round(seen.zoom * 100)) };
      }
      case "read-file": {
        const content = await person.readFile(asked.id);
        return content ? { content: Buffer.from(content).toString("base64") } : {};
      }
      case "set":
      case "themes":
        return actForPerson(person, asked);
      default:
        await act(from, asked);
        return {};
    }
  }

  async function act(from: OpenDocument, asked: Exclude<FromDocument, Answered>): Promise<void> {
    switch (asked.type) {
      case "open":
        used();
        if (isOutermost(from.part, from.frame)) {
          shown(asked.isLate);
        }
        person.open((push) => void tell(from, { type: "push", push }), from.end.signal);
        return findFrame(from);
      case "used":
        return used();
      case "check":
        return;
      case "mark":
        return passMark(from, asked.made);
      case "typed":
        return typed.note(from, asked.words);
      case "breadcrumb":
        return person.tellHappened({
          name: "breadcrumbs",
          event: events.recorded(asked.breadcrumb),
        });
      case "moved": {
        const { target, viewportWidth: windowWidth } = asked.moved;
        const place = await placed(from, windowWidth);
        return person.passMoved({ target, ...whereFrom(place, asked.moved) });
      }
      case "keep-file":
        return person.keepFile({
          id: asked.id,
          name: asked.name,
          content: readFromPage(from.part.protocol, { ...asked, contextId: from.contextId }),
        });
      default:
        await actForPerson(person, asked);
    }
  }

  async function putInto(part: Part): Promise<void> {
    const { protocol, root, tools } = part;
    const worldsOfPages = new Map<string, number>();
    async function comeAlong(frame: string): Promise<void> {
      const [tool] = [...tools].find(([, place]) => place === frame) ?? [];
      const world = worldsOfPages.get(frame);
      if (tool === undefined || world === undefined) {
        return;
      }
      const { result } = await run(part, tool, `${nameOfTool}.isHere()`);
      if (result?.value === false) {
        await run(part, world, scripts.world);
        await run(part, tool, scripts.tool());
      }
    }
    protocol.on("Page.frameNavigated", ({ frame }) => {
      if (isOutermost(part, frame.id)) {
        void events.opened(frame.url);
        person.loaded();
      }
      void comeAlong(frame.id);
    });
    protocol.on("Page.navigatedWithinDocument", ({ frameId, url }) => {
      if (isOutermost(part, frameId)) {
        events.changedUrl(url);
      }
    });
    protocol.on("Runtime.executionContextCreated", ({ context: { id, name, auxData } }) => {
      const frame = auxData?.frameId ?? root.id;
      if (name === nameOfWorld) {
        tools.set(id, frame);
        arrival.resolve();
        arrival = Promise.withResolvers();
      } else if (auxData?.isDefault) {
        worldsOfPages.set(frame, id);
      }
    });
    protocol.on("Runtime.executionContextDestroyed", ({ executionContextId: id }) =>
      endDocument(part, id),
    );
    protocol.on("Runtime.executionContextsCleared", () => endAll(part));
    protocol.on("Runtime.exceptionThrown", ({ timestamp, exceptionDetails: thrown }) => {
      const { executionContextId: id } = thrown;
      if ([...worldsOfPages.values()].some((world) => world === id)) {
        void events.threw(timestamp, thrown);
      } else {
        threw(part, id, thrown);
      }
    });
    protocol.on("Runtime.bindingCalled", ({ name, payload, executionContextId: id }) => {
      if (name === names.ask) {
        const asked: FromDocument = JSON.parse(payload);
        if (asked.type === "open") {
          endTool(part, id);
        }
        const from = documentIn(part, id) ?? openDocument(part, id);
        void answer(from, asked.request, find(from, asked));
      }
    });
    await Promise.all([
      protocol.send("Runtime.enable"),
      protocol.send("Page.enable"),
      protocol.send("Runtime.addBinding", { name: names.ask, executionContextName: nameOfWorld }),
      protocol.send("Page.addScriptToEvaluateOnNewDocument", {
        source: scripts.world,
        runImmediately: true,
      }),
      putTool(part),
    ]);
  }
  async function putTool(part: Part): Promise<void> {
    const { identifier } = await part.protocol.send<{ identifier: string }>(
      "Page.addScriptToEvaluateOnNewDocument",
      { source: scripts.tool(), worldName: nameOfWorld, runImmediately: true },
    );
    const before = installed.get(part);
    installed.set(part, identifier);
    if (before !== undefined) {
      await part.protocol.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: before });
    }
  }

  const partAround = (frame: Frame | null): Part | undefined =>
    frame ? (parts.get(frame) ?? partAround(frame.parentFrame())) : undefined;

  async function takeProcess(frame: Frame, session: CDPSession): Promise<void> {
    const protocol = protocolOf(session);
    const { frameTree } = await protocol.send<{ frameTree: FrameTree }>("Page.getFrameTree");
    if (parts.has(frame)) {
      await protocol.end();
      return;
    }
    const part: Part = {
      protocol,
      root: frameTree.frame,
      tools: new Map(),
      around: () => partAround(frame.parentFrame()),
    };
    parts.set(frame, part);
    session.once("close", () => {
      endAll(part);
      parts.delete(frame);
      takeFrame(frame);
    });
    await putInto(part);
  }
  function takeFrame(frame: Frame): void {
    if (!hasLeft && !frame.isDetached() && !parts.has(frame)) {
      page
        .context()
        .newCDPSession(frame)
        .then((session) => takeProcess(frame, session))
        .catch(() => undefined);
    }
  }

  interface ToolThere {
    readonly part: Part;
    readonly contextId: number;
  }
  function toolIn(frame: string | undefined): ToolThere | undefined {
    for (const part of parts.values()) {
      const [contextId] = [...part.tools].find(([, place]) => place === frame) ?? [];
      if (contextId !== undefined) {
        return { part, contextId };
      }
    }
    return undefined;
  }
  async function toolFor(selector: string | undefined): Promise<ToolThere | undefined> {
    const outermost = toolIn(parts.get(page.mainFrame())?.root.id);
    if (!outermost || selector === undefined) {
      return outermost;
    }
    const { part, contextId } = outermost;
    const expression = `${nameOfTool}.elementAt(${JSON.stringify(selector)})`;
    const { result } = await run(part, contextId, expression);
    const { node } = await part.protocol.send<{ node: { frameId?: string } }>("DOM.describeNode", {
      objectId: result?.objectId,
    });
    return toolIn(node.frameId);
  }

  await takeProcess(page.mainFrame(), await page.context().newCDPSession(page));
  events.wasHere();
  page.frames().forEach(takeFrame);
  page.on("framenavigated", takeFrame);
  return {
    async renew() {
      await Promise.allSettled([...parts.values()].map(putTool));
    },
    async frameAt(selector) {
      const part = parts.get(page.mainFrame());
      const [contextId] =
        [...(part?.tools ?? [])].find(([, frame]) => isOutermost(part as Part, frame)) ?? [];
      const element = await page.$(selector).catch(() => null);
      const document = await element?.contentFrame();
      if (!part || contextId === undefined || !document) {
        return undefined;
      }
      const { result } = await run(
        part,
        contextId,
        `JSON.stringify(${nameOfTool}.describeFrame(${nameOfTool}.elementAt(${JSON.stringify(selector)})))`,
      );
      const frame = JSON.parse(String(result?.value ?? "null")) as FrameHere | null;
      return frame ? { source: withoutSecrets(document.url()), scope: [frame] } : undefined;
    },
    async thingsAt(all, { frame, patience }) {
      const isOver = AbortSignal.timeout(patience);
      const over = new Promise<void>((resolve) => {
        isOver.addEventListener("abort", () => resolve(), { once: true });
      });
      const until = Date.now() + patience;
      const found: (Selectors | null)[] = all.map(() => null);
      let asked: number | undefined;
      while (!isOver.aborted && found.includes(null)) {
        const next = arrival.promise;
        const tool = await toolFor(frame).catch(() => undefined);
        if (tool && tool.contextId !== asked) {
          asked = tool.contextId;
          const given = `${JSON.stringify(all)}, ${Math.max(0, until - Date.now())}`;
          const question = `${nameOfTool}.describeThings(${given}).then(JSON.stringify)`;
          const { result } = await run(tool.part, tool.contextId, question, { awaitPromise: true });
          const described = JSON.parse(String(result?.value ?? "[]")) as Described;
          described.forEach((one, index) => {
            found[index] = one;
          });
        } else {
          await Promise.race([next, over]);
        }
      }
      return found;
    },
    async picture(withMarks) {
      const { protocol } = parts.get(page.mainFrame()) ?? {};
      if (!protocol) {
        throw new Refused("no-picture", "unfinished");
      }
      return Buffer.from(await camera.take(protocol, withMarks), "base64");
    },
    async storedHere() {
      const tool = await toolFor(undefined);
      const answer =
        tool && (await run(tool.part, tool.contextId, readStored, { returnByValue: true }));
      return answer?.result?.value as StoredByPage | undefined;
    },
    async leave() {
      hasLeft = true;
      events.stop();
      const all = [...parts.values()].map((part) => {
        for (const contextId of part.tools.keys()) {
          void run(part, contextId, `${nameOfTool}.leave()`);
        }
        endAll(part);
        return part.protocol.end();
      });
      await Promise.allSettled(all);
    },
  };
}
