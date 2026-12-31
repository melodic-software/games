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
  readonly result?: { readonly targetId?: string };
  readonly error?: unknown;
}

/** Playwright sees the window that shows `url` and what is opened from it, and no page of another tool. */
export async function connectToOwnPages(
  { stdin, stdout }: ChildProcessWithoutNullStreams,
  url: string,
): Promise<Browser> {
  const own = new Set<string>();
  const waiting = new Map<number, (answer: Message) => void>();
  const window = Promise.withResolvers<string>();
  let lastId = 0;

  const send = (message: object): boolean => stdin.write(`${JSON.stringify(message)}\n`);
  function ask(method: string, params: object): Promise<Message> {
    lastId -= 1;
    const id = lastId;
    send({ id, method, params });
    return new Promise((resolve) => waiting.set(id, resolve));
  }
  function take(targetId: string): Promise<Message> {
    own.add(targetId);
    stdin.write(`+${targetId}\n`);
    return ask("Target.attachToTarget", { targetId, flatten: true });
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
      if (!sessionId && method === "Target.setAutoAttach") {
        await take(await window.promise);
        transport.onmessage?.({ id, result: {} });
      } else if (!sessionId && method === "Target.createTarget") {
        transport.onmessage?.({ ...(await openWindow(params)), id });
      } else {
        send(message);
      }
    },
    close: () => void stdin.end(),
  };

  function receive(message: Message): void {
    const answered = waiting.get(message.id ?? 0);
    if (answered) {
      waiting.delete(message.id ?? 0);
      answered(message);
      return;
    }
    const target = message.params?.targetInfo;
    if (target?.url === url) {
      window.resolve(target.targetId);
    }
    const isOpenedByOwn = target?.type === "page" && own.has(target.openerId ?? "");
    if (isOpenedByOwn && !own.has(target.targetId)) {
      void take(target.targetId);
    }
    transport.onmessage?.(message);
  }
  async function receiveAll(): Promise<void> {
    for await (const line of linesOf(stdout)) {
      receive(JSON.parse(line));
    }
    window.reject(new Error("The browser closed before its window was ready."));
    transport.onclose?.();
  }

  void receiveAll();
  void ask("Target.setDiscoverTargets", { discover: true });
  await window.promise;
  return chromium.connectOverCDP(transport, { noDefaults: true });
}
