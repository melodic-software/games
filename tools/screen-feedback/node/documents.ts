import { randomUUID } from "node:crypto";

import type { CDPSession, Frame, Page } from "playwright-core";

import type { PersonSession } from "../core/contracts.ts";
import { Refused } from "../core/refused.ts";
import {
  type FramesAround,
  type FromDocument,
  type MadeHere,
  type Names,
  nameOfTool,
  type Outcome,
  type ToDocument,
} from "../core/wire.ts";
import { bundle, keepBundling } from "./bundle.ts";
import { boxOnPage, type FrameTree, type Part, scopeOf } from "./frames.ts";
import { programHasChanged } from "./program.ts";
import { protocolOf } from "./protocol.ts";

interface OpenDocument {
  readonly part: Part;
  readonly contextId: number;
  readonly frame: string;
  readonly end: AbortController;
}
export interface Scripts {
  readonly names: Names;
  /** The newest version. */
  tool(): string;
  readonly world: string;
}
interface Given {
  readonly person: PersonSession;
  readonly used: () => void;
  readonly shown: (isLate: boolean) => void;
}
export interface TabOfPerson {
  /** Puts the newest tool in the place of the one that is there. */
  renew(): Promise<void>;
  /** Takes the tool out of all documents. */
  leave(): Promise<void>;
}

const nameOfWorld = "screen-feedback";

/** Hears of each new version of the tool, until the clean-up ends that. */
export async function makeScripts(
  renewed: () => void,
  cleanUp: AsyncDisposableStack,
): Promise<Scripts> {
  const name = (): string => `f${randomUUID().replaceAll("-", "")}`;
  const names: Names = { ask: name(), hear: name(), world: name() };
  const withNames = (script: string): string =>
    `((NAMES) => {${script}\n})(${JSON.stringify(names)});`;
  let tool = "";
  function takeTool(script: string): void {
    const isFirst = tool === "";
    const next = withNames(script);
    // Why: two saves that follow at once can give the same version twice.
    if (next === tool || (!isFirst && programHasChanged())) {
      return;
    }
    tool = next;
    if (!isFirst) {
      renewed();
    }
  }
  const [world] = await Promise.all([
    bundle("world-in-page.ts"),
    keepBundling("open-feedback.ts", takeTool, cleanUp),
  ]);
  return { names, tool: () => tool, world: withNames(world) };
}

/**
 * Puts the tool into every document of a tab, also into those that come later. It runs in a world of
 * its own, so the page finds neither its functions nor what the person writes.
 */
export async function putToolInto(
  page: Page,
  scripts: Scripts,
  { person, used, shown }: Given,
): Promise<TabOfPerson> {
  const { names } = scripts;
  const documents = new Set<OpenDocument>();
  const parts = new Map<Frame, Part>();
  const installed = new Map<Part, string>();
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

  function run({ protocol }: Part, contextId: number, expression: string): void {
    // Why: a document may go away meanwhile. Nobody misses it then.
    protocol.send("Runtime.evaluate", { expression, contextId }).catch(() => undefined);
  }
  const tell = ({ part, contextId }: OpenDocument, told: ToDocument): void =>
    run(part, contextId, `${names.hear}(${JSON.stringify(JSON.stringify(told))})`);

  async function answer(from: OpenDocument, request: number, done: Promise<void>): Promise<void> {
    let outcome: Outcome = { isDone: true };
    try {
      await done;
    } catch (error) {
      if (error instanceof Refused) {
        outcome = {
          isDone: false,
          refused: { reason: error.reason, about: error.about },
        };
      } else {
        outcome = { isDone: false };
        process.stderr.write(`${String(error)}\n`);
      }
    }
    // Why: a newer tool in the same document counts its requests from the start.
    if (!from.end.signal.aborted) {
      tell(from, { type: "outcome", request, outcome });
    }
  }

  function tellFrame(to: OpenDocument, scope: FramesAround | undefined): void {
    if (scope) {
      tell(to, { type: "frame", scope });
    }
  }
  async function findFrame(of: OpenDocument): Promise<void> {
    // Why: the frame may be gone meanwhile.
    tellFrame(of, await scopeOf(of.part, of.frame).catch(() => undefined));
  }
  async function passMark(from: OpenDocument, made: MadeHere): Promise<void> {
    const { part, frame } = from;
    const { mark, gesture, box, windowWidth } = made;
    const [scope, boxHere] = await Promise.all([
      scopeOf(part, frame),
      boxOnPage(part, { frame, box, windowWidth }).catch(() => box),
    ]);
    tellFrame(from, scope);
    const spot = { ...mark.spot, ...(scope && { scope }) };
    person.passMark({ gesture, mark: { ...mark, spot }, box: boxHere });
  }

  async function act(from: OpenDocument, asked: FromDocument): Promise<void> {
    switch (asked.type) {
      case "open":
        used();
        if (from.frame === parts.get(page.mainFrame())?.root.id) {
          shown(asked.isLate);
        }
        person.open((push) => tell(from, { type: "push", push }), from.end.signal);
        return findFrame(from);
      case "used":
        return used();
      case "writing":
        return person.setWriting(asked.writing);
      case "tool":
        return person.useTool(asked.tool);
      case "mark":
        return passMark(from, asked.made);
      case "keep":
        return person.keep(asked.item);
      case "drop":
        return person.drop(asked.id);
      case "send":
        return person.send(asked.ids);
    }
  }

  async function putInto(part: Part): Promise<void> {
    const { protocol, root, tools } = part;
    protocol.on("Runtime.executionContextCreated", ({ context: { id, name, auxData } }) => {
      if (name === nameOfWorld) {
        tools.set(id, auxData?.frameId ?? root.id);
      }
    });
    protocol.on("Runtime.executionContextDestroyed", ({ executionContextId: id }) =>
      endDocument(part, id),
    );
    protocol.on("Runtime.executionContextsCleared", () => endAll(part));
    protocol.on("Runtime.bindingCalled", ({ name, payload, executionContextId: id }) => {
      if (name === names.ask) {
        const asked: FromDocument = JSON.parse(payload);
        if (asked.type === "open") {
          endTool(part, id);
        }
        const from = documentIn(part, id) ?? openDocument(part, id);
        void answer(from, asked.request, act(from, asked));
      }
    });
    await Promise.all([
      protocol.send("Runtime.enable"),
      protocol.send("Page.enable"),
      protocol.send("Runtime.addBinding", {
        name: names.ask,
        executionContextName: nameOfWorld,
      }),
      protocol.send("Page.addScriptToEvaluateOnNewDocument", {
        source: scripts.world,
        runImmediately: true,
      }),
      putTool(part),
    ]);
  }
  async function putTool(part: Part): Promise<void> {
    const before = installed.get(part);
    const { identifier } = await part.protocol.send<{ identifier: string }>(
      "Page.addScriptToEvaluateOnNewDocument",
      { source: scripts.tool(), worldName: nameOfWorld, runImmediately: true },
    );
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
  // Why: a frame can change its process, and it can be gone meanwhile. One in the process of the page around it has no session: what is put into that page reaches it.
  function takeFrame(frame: Frame): void {
    if (!hasLeft && !frame.isDetached() && !parts.has(frame)) {
      page
        .context()
        .newCDPSession(frame)
        .then((session) => takeProcess(frame, session))
        .catch(() => undefined);
    }
  }

  await takeProcess(page.mainFrame(), await page.context().newCDPSession(page));
  page.frames().forEach(takeFrame);
  page.on("framenavigated", takeFrame);
  return {
    async renew() {
      await Promise.allSettled([...parts.values()].map(putTool));
    },
    async leave() {
      hasLeft = true;
      const all = [...parts.values()].map((part) => {
        for (const contextId of part.tools.keys()) {
          run(part, contextId, `${nameOfTool}.leave()`);
        }
        endAll(part);
        return part.protocol.end();
      });
      await Promise.allSettled(all);
    },
  };
}
