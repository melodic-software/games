import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate as settled } from "node:timers/promises";

import { plannedOption, plannedQuestion, planWith } from "../node/fixtures/prepared-round.ts";

function standInPage(t: TestContext, more: Record<string, unknown> = {}) {
  const observers: Watcher[] = [];
  class Watcher {
    isLive = false;
    constructor() {
      observers.push(this);
    }
    observe(): void {
      this.isLive = true;
    }
    disconnect(): void {
      this.isLive = false;
    }
  }
  class Part extends EventTarget {
    textContent = "";
    hidden = false;
    readonly clientWidth = 200;
    readonly clientHeight = 40;
    readonly childElementCount = 0;
    readonly dataset: Record<string, string> = {};
    readonly style = { setProperty: (): void => undefined };
    readonly classList = { toggle: (): void => undefined, add: (): void => undefined };
    readonly append = (): void => undefined;
    readonly remove = (): void => undefined;
    readonly replaceChildren = (): void => undefined;
    readonly setAttribute = (): void => undefined;
    readonly getRootNode = (): Part => this;
    readonly toggleAttribute = (): void => undefined;
    readonly play = async (): Promise<void> => undefined;
    readonly pause = (): void => undefined;
  }
  const page: Record<string, unknown> = {
    document: {
      createElement: () => new Part(),
      createElementNS: () => new Part(),
      timeline: { currentTime: null },
    },
    ShadowRoot: class {},
    Node: Part,
    ResizeObserver: Watcher,
    MutationObserver: Watcher,
    addEventListener: () => undefined,
    getComputedStyle: () => ({
      fontSize: "16px",
      paddingLeft: "0",
      paddingRight: "0",
      paddingTop: "0",
      paddingBottom: "0",
    }),
    ...more,
  };
  for (const [name, value] of Object.entries(page)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() =>
      before
        ? Object.defineProperty(globalThis, name, before)
        : Reflect.deleteProperty(globalThis, name),
    );
  }
  const live = (): number => observers.filter((one) => one.isLive).length;
  return { observers, live, part: () => new Part() as unknown as HTMLElement };
}

const oneQuestion = {
  id: "round",
  title: "Round",
  questions: [
    { id: "q", question: "Which?", options: [{ id: "a", name: "A", shows: [], isToday: false }] },
  ],
};

test("the page guards the newest answer through a failed save and the lamp's retry", async (t) => {
  const page = new EventTarget();
  const canLeave = () => page.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  const sent: number[] = [];
  const plan = { ...planWith(plannedQuestion([plannedOption("ripples")])), isPractice: true };
  standInPage(t, {
    addEventListener: page.addEventListener.bind(page),
    fetch: async (_path: string, { body }: RequestInit) => {
      sent.push(JSON.parse(String(body)).answer.changedAt);
      if (sent.length === 1) {
        throw new Error("offline");
      }
      return new Response();
    },
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { openAnswerSaving } = await import("./answer/save-answer.ts");
  const saver = openAnswerSaving(
    { visit: 1, edition: "first", plan, answer: null },
    () => undefined,
  );
  assert.ok(canLeave());
  saver.save({ ...saver.start, changedAt: 1 });
  saver.save({ ...saver.start, changedAt: 2 });
  assert.ok(!canLeave());
  t.mock.timers.tick(300);
  assert.equal(saver.node.dataset.state, "saving");
  await settled();
  assert.equal(saver.node.dataset.state, "failed");
  t.mock.timers.tick(2499);
  assert.deepEqual(sent, [2]);
  assert.ok(!canLeave());
  t.mock.timers.tick(1);
  await saver.allSaved();
  assert.deepEqual(sent, [2, 2]);
  assert.equal(saver.node.dataset.state, "failed");
  t.mock.timers.tick(260);
  await settled();
  assert.equal(saver.node.dataset.state, "saved");
  assert.ok(canLeave());
});

test("fitted tiles stop watching their place after teardown", async (t) => {
  const { live, part } = standInPage(t);
  const { fitTiles } = await import("./options/fit-tiles.ts");
  const fitting = fitTiles({ place: part(), tiles: part() });
  assert.equal(live(), 1);
  fitting.dispose();
  assert.equal(live(), 0);
});

test("peaks that arrive for an earlier sound, or after teardown, are ignored", async (t) => {
  const answers: (() => void)[] = [];
  class Context {
    decodeAudioData = async () => ({ getChannelData: () => new Float32Array(8) });
  }
  const { observers, live } = standInPage(t, {
    fetch: () =>
      new Promise((resolve) =>
        answers.push(() => resolve({ arrayBuffer: async () => new ArrayBuffer(8) })),
      ),
    OfflineAudioContext: Context,
    HTMLVideoElement: class {},
  });
  const { openPlayer } = await import("./media/media-player.ts");
  const player = openPlayer({ clicked: () => undefined });
  const sound = (address: string) =>
    ({ kind: "sound", address, file: address }) as unknown as Parameters<typeof player.show>[0];
  const arrive = async (): Promise<void> => {
    for (const answer of answers.splice(0)) {
      answer();
    }
    await settled();
  };

  player.show(sound("first"));
  player.show(sound("second"));
  await arrive();
  assert.equal(observers.length, 1, "only the sound that is open is watched");
  player.show(sound("third"));
  assert.equal(live(), 0, "opening another sound ends the watch on the one before");
  player.dispose();
  await arrive();
  assert.equal(observers.length, 1);
  assert.equal(live(), 0);
});

test("the result page ends its watches before it is drawn again, and on teardown", async (t) => {
  const { live } = standInPage(t);
  const { openResult } = await import("./summary/result.ts");
  const { answerTo } = await import("../core/answer.ts");
  const plan = oneQuestion as unknown as Parameters<typeof openResult>[0]["plan"];
  const answer = answerTo(plan, "someone", null);
  Object.assign(answer.questions[0]?.options[0] ?? {}, { words: "Too dark" });
  const nothing = (): void => undefined;
  const result = openResult({ plan, go: nothing, write: nothing, finish: nothing });
  const softEndWatches = live();
  result.show(answer);
  const drawn = live();
  assert.equal(drawn, softEndWatches + 1);
  result.show(answer);
  assert.equal(live(), drawn, "drawing again does not pile watches up");
  result.dispose();
  assert.equal(live(), 0);
});

test("the last page ends its watches when a person goes back to change the answer", async (t) => {
  const { live } = standInPage(t);
  const { openFinishing } = await import("./summary/finishing.ts");
  const { answerTo } = await import("../core/answer.ts");
  const plan = oneQuestion as unknown as Parameters<typeof openFinishing>[0]["saver"]["plan"];
  const answer = { ...answerTo(plan, "someone", null), isFinished: true };
  const finishing = openFinishing({
    saver: { plan, allSaved: async () => undefined },
    session: { now: answer } as Parameters<typeof openFinishing>[0]["session"],
    page: { hidden: false } as HTMLElement,
    hang: () => undefined,
    viewNow: () => "result",
    goOn: () => undefined,
  });
  await finishing.endOnceSaved();
  assert.ok(live() > 0);
  finishing.leave();
  assert.equal(live(), 0);
});
