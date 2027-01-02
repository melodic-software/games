import type { ChildProcessWithoutNullStreams } from "node:child_process";

import { type Browser, type ConnectOverCDPTransport, chromium } from "playwright-core";

import { linesOf } from "./lines-of.ts";

interface Target {
  readonly targetId: string;
  readonly type: string;
  readonly url: string;
  readonly openerId?: string;
}

interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: { readonly targetInfo?: Target } & Record<string, unknown>;
  readonly sessionId?: string;
  readonly result?: { readonly targetId?: string; readonly windowId?: number };
  readonly error?: unknown;
}

export class LateWindow extends Error {}

export async function connectToOwnPages(
  { stdin, stdout }: ChildProcessWithoutNullStreams,
  url: string,
): Promise<Browser> {
  const own = new Set<string>();
  const others = new Set<string>();
  const ownWindows = new Set<number | undefined>();
  const waiting = new Map<number, (answer: Message) => void>();
  const window = Promise.withResolvers<string>();
  let shown: string | undefined;
  let lastId = 0;
  let hasEnded = false;

  const send = (message: object): boolean => stdin.write(`${JSON.stringify(message)}\n`);
  function ask(method: string, params: object): Promise<Message> {
    lastId -= 1;
    const id = lastId;
    send({ id, method, params });
    return new Promise((resolve) => waiting.set(id, resolve));
  }
  async function windowOf(targetId: string): Promise<number | undefined> {
    return (await ask("Browser.getWindowForTarget", { targetId })).result?.windowId;
  }
  async function take(targetId: string): Promise<Message> {
    own.add(targetId);
    stdin.write(`+${targetId}\n`);
    ownWindows.add(await windowOf(targetId));
    return ask("Target.attachToTarget", { targetId, flatten: true });
  }
  async function takeFromOwnWindow(targetId: string): Promise<void> {
    others.add(targetId);
    const windowId = await windowOf(targetId);
    if (windowId !== undefined && ownWindows.has(windowId) && !own.has(targetId)) {
      await take(targetId);
    }
  }
  async function openWindow(params: object): Promise<Message> {
    const answer = await ask("Target.createTarget", { ...params, newWindow: true });
    if (answer.result?.targetId) {
      await take(answer.result.targetId);
    }
    return answer;
  }

  const transport: ConnectOverCDPTransport = {
    async send(message: Message) {
      const { id, method, params = {}, sessionId } = message;
      if (hasEnded) {
        queueMicrotask(() => transport.onclose?.());
      } else if (!sessionId && method === "Target.setAutoAttach") {
        await take(await window.promise);
        transport.onmessage?.({ id, result: {} });
        for (const targetId of others) {
          void takeFromOwnWindow(targetId);
        }
      } else if (!sessionId && method === "Target.createTarget") {
        transport.onmessage?.({ ...(await openWindow(params)), id });
      } else {
        send(message);
      }
    },
    close: () => void stdin.end(),
  };

  function noteTarget({ targetId, type, url: address, openerId = "" }: Target): void {
    if (address === url) {
      shown ??= targetId;
      window.resolve(shown);
      if (targetId !== shown) {
        void ask("Target.closeTarget", { targetId });
      }
    }
    if (type !== "page" || own.has(targetId)) {
      return;
    }
    if (own.has(openerId)) {
      void take(targetId);
    } else if (!others.has(targetId)) {
      void takeFromOwnWindow(targetId);
    }
  }
  function receive(message: Message): void {
    const { id = 1, params } = message;
    if (id <= 0) {
      waiting.get(id)?.(message);
      waiting.delete(id);
      return;
    }
    if (params?.targetInfo) {
      noteTarget(params.targetInfo);
    }
    transport.onmessage?.(message);
  }
  async function receiveAll(): Promise<void> {
    for await (const line of linesOf(stdout)) {
      const message: Message = JSON.parse(line);
      if (message.method === "Window.isLate") {
        window.reject(new LateWindow());
        return;
      }
      receive(message);
    }
    window.reject(new Error("The browser closed before its window was ready."));
    hasEnded = true;
    transport.onclose?.();
  }

  void receiveAll();
  await window.promise;
  return chromium.connectOverCDP(transport, { noDefaults: true });
}
