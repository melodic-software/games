import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { openCamera } from "./picture.ts";
import type { Protocol } from "./protocol.ts";

const windowThatShows = (picture: () => string): Protocol =>
  ({
    async send() {
      await setImmediate();
      return { data: picture() };
    },
  }) as Partial<Protocol> as Protocol;

test("a mark that follows another at once has its picture too, and neither shows the tool", async () => {
  let isHidden = false;
  const turn = async (next: boolean): Promise<boolean> => {
    await setImmediate();
    const wasHidden = isHidden;
    isHidden = next;
    return isHidden || wasHidden;
  };
  const camera = openCamera({
    findClosedRoots: async () => true,
    hideFrames: async () => true,
    hidePage: () => turn(true),
    show: () => turn(false),
  });
  const protocol = windowThatShows(() => (isHidden ? "the page" : "the tool"));
  assert.deepEqual(await Promise.all([camera.take(protocol, true), camera.take(protocol, false)]), [
    "the page",
    "the page",
  ]);
});

for (const unsure of ["find", "hide", "show"]) {
  test(`there is no picture when the page is not sure to ${unsure} what is private`, async () => {
    const asked: string[] = [];
    const answer = async (what: string): Promise<boolean> => {
      asked.push(what);
      return what !== unsure;
    };
    const camera = openCamera({
      findClosedRoots: () => answer("find"),
      hideFrames: async () => true,
      hidePage: () => answer("hide"),
      show: () => answer("show"),
    });
    const protocol = windowThatShows(() => "a secret");
    await assert.rejects(camera.take(protocol, false), { reason: "no-picture", about: "private" });
    assert.equal(asked.at(-1), "show", "the page comes back");
  });
}

for (const step of ["finding", "hiding", "capturing", "showing"]) {
  test(`a picture that comes too late says that ${step} was waited for`, async (t) => {
    const limit = new AbortController();
    t.mock.method(AbortSignal, "timeout", () => limit.signal);
    const answer = <Answer>(asked: string, given: Answer): Promise<Answer> => {
      if (asked !== step) {
        return Promise.resolve(given);
      }
      limit.abort();
      return new Promise(() => undefined);
    };
    const camera = openCamera({
      findClosedRoots: () => answer("finding", true),
      hideFrames: () => answer("hiding", true),
      async hidePage() {
        assert.notEqual(step, "hiding", "the page is not hidden for no picture");
        return true;
      },
      show: () => answer("showing", true),
    });
    const protocol = { send: () => answer("capturing", { data: "" }) } as Partial<Protocol>;
    await assert.rejects(camera.take(protocol as Protocol, false), {
      reason: "no-picture",
      about: `late-${step}`,
    });
  });
}

test("a picture that the browser refuses is no late one", async () => {
  const camera = openCamera({
    findClosedRoots: async () => true,
    hideFrames: async () => true,
    hidePage: async () => true,
    show: async () => true,
  });
  const protocol = { send: () => Promise.reject(new Error("refused")) } as Partial<Protocol>;
  await assert.rejects(camera.take(protocol as Protocol, false), {
    reason: "no-picture",
    about: "failed",
  });
});

test("all that is asked for while one picture is taken shares the next one", async () => {
  let taken = 0;
  const camera = openCamera({
    findClosedRoots: async () => true,
    hideFrames: async () => true,
    hidePage: async () => true,
    show: async () => true,
  });
  const protocol = windowThatShows(() => {
    taken += 1;
    return `picture ${taken}`;
  });
  const first = camera.take(protocol, false);
  await setImmediate();
  const others = Array.from({ length: 40 }, () => camera.take(protocol, false));
  assert.equal(await first, "picture 1");
  assert.deepEqual(new Set(await Promise.all(others)), new Set(["picture 2"]));
  assert.equal(await camera.take(protocol, false), "picture 3");
});

test("pictures that wait for each other share one time limit", async (t) => {
  const limits: AbortController[] = [];
  t.mock.method(AbortSignal, "timeout", () => {
    const limit = new AbortController();
    limits.push(limit);
    return limit.signal;
  });
  const camera = openCamera({
    findClosedRoots: () => new Promise(() => undefined),
    hideFrames: async () => true,
    hidePage: async () => true,
    show: async () => true,
  });
  const protocol = windowThatShows(() => "the page");
  const taken = Promise.allSettled(
    [false, true, false].map((withMarks) => camera.take(protocol, withMarks)),
  );
  await setImmediate();
  for (const limit of limits) {
    limit.abort();
  }
  const why = (await taken).map((one) => one.status === "rejected" && one.reason.about);
  assert.deepEqual(why, ["late-finding", "late-waiting", "late-waiting"]);
});
