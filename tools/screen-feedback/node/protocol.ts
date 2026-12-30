import type { CDPSession } from "playwright-core";

interface Heard {
  "Runtime.executionContextDestroyed": { readonly executionContextId: number };
  "Runtime.executionContextsCleared": object;
  "Runtime.executionContextCreated": {
    readonly context: {
      readonly id: number;
      readonly auxData?: { readonly frameId?: string };
    };
  };
  "Runtime.bindingCalled": {
    readonly name: string;
    readonly payload: string;
    readonly executionContextId: number;
  };
  "Target.attachedToTarget": {
    readonly sessionId: string;
    readonly targetInfo: { readonly type: string; readonly targetId: string };
  };
  "Target.detachedFromTarget": { readonly sessionId: string };
  "Target.receivedMessageFromTarget": {
    readonly sessionId: string;
    readonly message: string;
  };
}
/** The protocol of the browser for one process of a page. */
export interface Protocol {
  send(method: string, given?: object): Promise<unknown>;
  on<Name extends keyof Heard>(name: Name, hear: (told: Heard[Name]) => void): void;
}

export const protocolOf = (session: CDPSession): Protocol => ({
  send: (method, given) => session.send(method as never, given as never),
  on: (name, hear) => void session.on(name as never, hear as never),
});

/** The driver gives no session for a frame in a process of its own, so its messages travel inside those of the page. */
export function protocolInside(parent: Protocol, sessionId: string) {
  const open = new Map<number, PromiseWithResolvers<unknown>>();
  const listeners = new Map<string, ((told: never) => void)[]>();
  let last = 0;
  const protocol: Protocol = {
    send(method, params = {}) {
      last += 1;
      const answer = Promise.withResolvers<unknown>();
      open.set(last, answer);
      const message = JSON.stringify({ id: last, method, params });
      parent.send("Target.sendMessageToTarget", { sessionId, message }).catch(answer.reject);
      return answer.promise;
    },
    on(name, hear) {
      listeners.set(name, [...(listeners.get(name) ?? []), hear]);
    },
  };
  return {
    protocol,
    take(message: string): void {
      const { id, method, params, result, error } = JSON.parse(message);
      if (id === undefined) {
        for (const hear of listeners.get(method) ?? []) {
          hear(params as never);
        }
        return;
      }
      const answer = open.get(id);
      open.delete(id);
      if (error) {
        answer?.reject(new Error(error.message));
      } else {
        answer?.resolve(result);
      }
    },
    end(): void {
      for (const { reject } of open.values()) {
        reject(new Error("The frame is gone."));
      }
      open.clear();
    },
  };
}
