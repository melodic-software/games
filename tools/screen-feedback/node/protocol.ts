import type { CDPSession } from "playwright-core";

export interface Thrown {
  readonly text: string;
  readonly executionContextId?: number;
  readonly exception?: { readonly description?: string; readonly value?: unknown };
  readonly url?: string;
  readonly stackTrace?: { readonly callFrames: readonly { readonly url: string }[] };
}
interface Heard {
  "Runtime.exceptionThrown": { readonly timestamp: number; readonly exceptionDetails: Thrown };
  "Runtime.executionContextDestroyed": { readonly executionContextId: number };
  "Runtime.executionContextsCleared": object;
  "Runtime.executionContextCreated": {
    readonly context: {
      readonly id: number;
      readonly name: string;
      readonly auxData?: { readonly frameId?: string; readonly isDefault?: boolean };
    };
  };
  "Page.frameNavigated": { readonly frame: { readonly id: string; readonly url: string } };
  "Page.navigatedWithinDocument": { readonly frameId: string; readonly url: string };
  "Runtime.bindingCalled": {
    readonly name: string;
    readonly payload: string;
    readonly executionContextId: number;
  };
}
export interface Protocol {
  send<Answer = unknown>(method: string, given?: object): Promise<Answer>;
  end(): Promise<void>;
  on<Name extends keyof Heard>(name: Name, hear: (told: Heard[Name]) => void): void;
}

export const protocolOf = (session: CDPSession): Protocol => ({
  send: <Answer>(method: string, given?: object) =>
    session.send(method as never, given as never) as Promise<Answer>,
  end: () => session.detach(),
  on: (name, hear) => void session.on(name as never, hear as never),
});
