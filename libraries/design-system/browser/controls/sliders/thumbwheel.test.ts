import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { wheel } from "./thumbwheel.ts";

function standInPage(t: TestContext) {
  const asked: (() => void)[] = [];
  const colors: string[] = [];
  const pen = {
    scale: () => undefined,
    fillRect: () => undefined,
    createLinearGradient: () => ({
      addColorStop: (_at: number, color: string) => colors.push(color),
    }),
  };
  class Part extends EventTarget {
    readonly clientWidth = 200;
    readonly clientHeight = 40;
    readonly setAttribute = (): void => undefined;
    readonly append = (): void => undefined;
    readonly getContext = (): typeof pen => pen;
    readonly getRootNode = (): Part => this;
  }
  const page = {
    document: {
      createElement: () => new Part(),
      fonts: { ready: Promise.resolve() },
      timeline: { currentTime: null },
    },
    ShadowRoot: class {},
    ResizeObserver: class {
      observe = (): void => undefined;
    },
    devicePixelRatio: 1,
    addEventListener: () => undefined,
    requestAnimationFrame: (paint: () => void) => asked.push(paint),
    getComputedStyle: () => ({
      fontSize: "16px",
      getPropertyValue: (name: string) => ` ${name} `,
    }),
  };
  for (const [name, value] of Object.entries(page)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() =>
      before
        ? Object.defineProperty(globalThis, name, before)
        : Reflect.deleteProperty(globalThis, name),
    );
  }
  const frame = (): string[] => {
    for (const paint of asked.splice(0)) {
      paint();
    }
    return colors.splice(0);
  };
  return { asked, frame };
}

test("a wheel paints once a frame, in the colors of its look", (t) => {
  const { asked, frame } = standInPage(t);
  const { show } = wheel({ name: "Time", ribsAcross: 20, turn: () => undefined, keys: {} });
  const shown = { place: 0, first: 0, last: 9, words: "" };
  show(shown);
  show({ ...shown, place: 1 });
  assert.equal(asked.length, 1, "two changes ask for one frame");
  const painted = frame();
  assert.equal(painted.length, 13, "seven stops round the wheel, and six over its rims");
  assert.deepEqual(painted.slice(0, 4), [
    "--wheel-edge",
    "--wheel-side",
    "--wheel-near",
    "--wheel-top",
  ]);
  assert.equal(painted.at(-1), "color-mix(in srgb, --wheel-edge 80%, transparent)");
  show(shown);
  assert.equal(asked.length, 1, "the next change asks again");
  assert.equal(frame().length, 13);
});
