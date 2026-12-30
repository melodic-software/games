import { randomUUID } from "node:crypto";

import type { Page } from "playwright-core";

import { withoutSecrets } from "../core/address.ts";
import type { Box, PersonSession } from "../core/contracts.ts";
import { Refused } from "../core/refused.ts";
import type { FromDocument, MadeHere, Names, Outcome, ToDocument } from "../core/wire.ts";
import { bundle } from "./bundle.ts";
import { type Protocol, protocolInside, protocolOf } from "./protocol.ts";

interface Part {
  readonly protocol: Protocol;
  readonly rootFrame: string;
  readonly around?: Part;
}
interface OpenDocument {
  tell(told: ToDocument): void;
  readonly end: AbortController;
  editor?: AbortController;
}
export interface Scripts {
  readonly names: Names;
  readonly tool: string;
  readonly world: string;
}
export interface TabOfPerson {
  /** Takes the tool out of all documents. */
  leave(): Promise<void>;
}

const nameOfWorld = "screen-feedback";

export async function makeScripts(): Promise<Scripts> {
  const name = (): string => `f${randomUUID().replaceAll("-", "")}`;
  const names: Names = { ask: name(), hear: name(), world: name() };
  const withNames = (script: string): string =>
    `((NAMES) => {${script}\n})(${JSON.stringify(names)});`;
  const [tool, world] = await Promise.all([bundle("open-feedback.ts"), bundle("world-in-page.ts")]);
  return { names, tool: withNames(tool), world: withNames(world) };
}

/**
 * Puts the tool into every document of a tab, also into those that come later. It runs in a world of
 * its own, so the page finds neither its functions nor what the person writes.
 */
export async function putToolInto(
  page: Page,
  scripts: Scripts,
  { person, used }: { readonly person: PersonSession; readonly used: () => void },
): Promise<TabOfPerson> {
  const { names } = scripts;
  const documents = new Set<OpenDocument>();

  function openDocument(part: Part, contextId: number): OpenDocument {
    const end = new AbortController();
    const tell = (told: ToDocument): void => {
      const expression = `${names.hear}(${JSON.stringify(JSON.stringify(told))})`;
      // Why: a document may go away while it is told something. Nobody misses it then.
      part.protocol.send("Runtime.evaluate", { expression, contextId }).catch(() => undefined);
    };
    const opened: OpenDocument = { tell, end };
    documents.add(opened);
    end.signal.addEventListener("abort", () => {
      documents.delete(opened);
      opened.editor?.abort();
    });
    return opened;
  }

  async function answer(
    { tell }: OpenDocument,
    request: number,
    act: () => Promise<void>,
  ): Promise<void> {
    let outcome: Outcome = { isDone: true };
    try {
      await act();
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
    tell({ type: "outcome", request, outcome });
  }

  async function passMark(part: Part, frame: string, made: MadeHere): Promise<void> {
    const { mark, gesture, box, windowWidth } = made;
    const isFrame = frame !== part.rootFrame || part.around !== undefined;
    person.passMark({
      gesture,
      mark: isFrame ? { ...mark, spot: { ...mark.spot, scope: withoutSecrets(page.url()) } } : mark,
      box: await boxOnPage(part, { frame, box, windowWidth }).catch(() => box),
    });
  }

  function take(from: OpenDocument, where: { part: Part; frame: string }, asked: FromDocument) {
    switch (asked.type) {
      case "open":
        used();
        person.open((push) => from.tell({ type: "push", push }), from.end.signal);
        return;
      case "used":
        used();
        return;
      case "open-editor":
        from.editor = new AbortController();
        person.openEditor(from.editor.signal);
        return;
      case "close-editor":
        from.editor?.abort();
        return;
      case "tool":
        person.useTool(asked.tool);
        return;
      case "mark":
        void passMark(where.part, where.frame, asked.made);
        return;
      case "keep":
        void answer(from, asked.request, () => person.keep(asked.item));
        return;
      case "drop":
        void answer(from, asked.request, () => person.drop(asked.id));
        return;
      case "send":
        void answer(from, asked.request, () => person.send(asked.ids));
        return;
    }
  }

  // Why: a frame waits until it is told to run. What is sent before that comes before its scripts, so nothing may be awaited here first.
  async function putInto(part: Part): Promise<() => void> {
    const { protocol } = part;
    const frames = new Map<number, string>();
    const here = new Map<number, OpenDocument>();
    const inside = new Map<string, ReturnType<typeof protocolInside> & { leave?: () => void }>();

    function endOf(contextId: number): void {
      here.get(contextId)?.end.abort();
      here.delete(contextId);
      frames.delete(contextId);
    }
    function endAll(): void {
      for (const contextId of [...here.keys()]) {
        endOf(contextId);
      }
      for (const one of inside.values()) {
        one.leave?.();
      }
    }

    protocol.on("Runtime.executionContextCreated", ({ context: { id, auxData } }) =>
      frames.set(id, auxData?.frameId ?? part.rootFrame),
    );
    protocol.on("Runtime.executionContextDestroyed", (told) => endOf(told.executionContextId));
    protocol.on("Runtime.executionContextsCleared", endAll);
    protocol.on("Runtime.bindingCalled", ({ name, payload, executionContextId: id }) => {
      if (name === names.ask) {
        const from = here.get(id) ?? openDocument(part, id);
        here.set(id, from);
        take(from, { part, frame: frames.get(id) ?? part.rootFrame }, JSON.parse(payload));
      }
    });
    protocol.on("Target.receivedMessageFromTarget", ({ sessionId, message }) =>
      inside.get(sessionId)?.take(message),
    );
    protocol.on("Target.detachedFromTarget", ({ sessionId }) => {
      inside.get(sessionId)?.leave?.();
      inside.get(sessionId)?.end();
      inside.delete(sessionId);
    });
    protocol.on("Target.attachedToTarget", ({ sessionId, targetInfo }) => {
      const child: ReturnType<typeof protocolInside> & { leave?: () => void } = protocolInside(
        protocol,
        sessionId,
      );
      inside.set(sessionId, child);
      const isReady =
        targetInfo.type === "iframe"
          ? putInto({
              protocol: child.protocol,
              rootFrame: targetInfo.targetId,
              around: part,
            })
          : Promise.resolve(undefined);
      // Why: the frame waits for this call, and it may be gone before.
      void Promise.all([
        isReady.then((leave) => leave && Object.assign(child, { leave })),
        child.protocol.send("Runtime.runIfWaitingForDebugger"),
      ]).catch(() => undefined);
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
      protocol.send("Page.addScriptToEvaluateOnNewDocument", {
        source: scripts.tool,
        worldName: nameOfWorld,
        runImmediately: true,
      }),
      protocol.send("Target.setAutoAttach", {
        autoAttach: true,
        waitForDebuggerOnStart: true,
        flatten: false,
      }),
    ]);
    return endAll;
  }

  const session = await page.context().newCDPSession(page);
  const protocol = protocolOf(session);
  const { frameTree } = (await protocol.send("Page.getFrameTree")) as {
    frameTree: { frame: { id: string } };
  };
  const endAll = await putInto({ protocol, rootFrame: frameTree.frame.id });
  page.once("close", endAll);
  return {
    async leave() {
      for (const { tell } of documents) {
        tell({ type: "leave" });
      }
      endAll();
      await session.detach().catch(() => undefined);
    },
  };
}

interface InFrame {
  readonly frame: string;
  readonly box: Box;
  readonly windowWidth: number;
}

// Why: a page may have moved, scrolled or scaled its frames, so the browser is asked where they are now.
async function boxOnPage(part: Part, { frame, box, windowWidth }: InFrame): Promise<Box> {
  const holder = frame === part.rootFrame ? part.around : part;
  if (!holder) {
    return box;
  }
  const { protocol } = holder;
  const owner = (await protocol.send("DOM.getFrameOwner", {
    frameId: frame,
  })) as {
    backendNodeId: number;
  };
  const { model } = (await protocol.send("DOM.getBoxModel", owner)) as {
    model: {
      content: [number, number, number, number, number, number, number, number];
    };
  };
  const [left, top, right] = model.content;
  const scale = (right - left) / windowWidth;
  const moved: Box = {
    x: left + box.x * scale,
    y: top + box.y * scale,
    width: box.width * scale,
    height: box.height * scale,
  };
  const { cssLayoutViewport } = (await protocol.send("Page.getLayoutMetrics")) as {
    cssLayoutViewport: { clientWidth: number };
  };
  return boxOnPage(holder, {
    frame: holder.rootFrame,
    box: moved,
    windowWidth: cssLayoutViewport.clientWidth,
  });
}
