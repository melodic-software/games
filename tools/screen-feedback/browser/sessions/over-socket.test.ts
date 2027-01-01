import assert from "node:assert/strict";
import { test } from "node:test";

import { sessionOverSocket } from "./over-socket.ts";

const tries: EventTarget[] = [];
class ClosedSocket extends EventTarget {
  onclose: (() => void) | null = null;
  constructor() {
    super();
    tries.push(this);
    setTimeout(() => this.onclose?.());
  }
  close(): void {
    this.onclose = null;
  }
}

test("without a connection the tries become rarer, and a look at the page tries at once", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const sessionStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  Object.assign(globalThis, {
    window: globalThis,
    top: globalThis,
    document,
    sessionStorage,
    location: { href: "http://localhost/" },
    addEventListener: () => undefined,
    WebSocket: ClosedSocket,
  });
  const over = new AbortController();
  const session = sessionOverSocket("http://localhost/session", { connected: () => undefined });
  session.open(() => undefined, over.signal);
  const pass = (seconds: number): void => {
    for (let second = 0; second < seconds; second += 1) {
      t.mock.timers.tick(1000);
    }
  };
  pass(5);
  assert.ok(tries.length >= 3, `${tries.length} tries in the first five seconds`);
  pass(55);
  assert.ok(tries.length <= 10, `${tries.length} tries in a minute`);
  const before = tries.length;
  document.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(0);
  assert.equal(tries.length, before + 1);
  over.abort();
  pass(60);
  assert.equal(tries.length, before + 1);
});
