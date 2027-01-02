import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { intake } from "../browser/deliveries/intake.ts";
import { comment, id, snapshot, target } from "../core/fixtures/conversation.ts";
import { type SmallService, smallService } from "./fixtures/small-service.ts";

const { fetch } = globalThis;
let service: SmallService;
let errors: string[] = [];
beforeEach(() => {
  service = smallService();
  errors = [];
  globalThis.reportError = (error: Error) => void errors.push(error.message);
  globalThis.fetch = async (_, init) => {
    const answer = service.answer(String(init?.body));
    if (!answer) {
      throw new TypeError("The network failed.");
    }
    return new Response(answer.body, answer);
  };
});
afterEach(() => {
  globalThis.fetch = fetch;
});

const seenAt = (now: object, more = {}) =>
  comment(1, "Too slow", {
    target: [
      {
        ...target(31),
        state: {
          ...snapshot(50, { pageState: { description: "Lap 2", now: JSON.stringify(now) } }),
          ...more,
        },
      },
    ],
  });
const attachments = [
  { filename: "picture-1.png", mimeType: "image/png", bytesBase64: "iVBORw0KGgoAAAAN" },
];
function deliveryWith({ pictures = 0 } = {}) {
  const parted = new Set<string>();
  const delivery = intake(
    { endpoint: "https://example.org/v1/intake", repository: "example/app", kind: "new-issue" },
    { attach: async () => ({ attachments: attachments.slice(0, pictures), leftOut: 0 }), parted },
  );
  return { delivery, parted };
}
const came = () =>
  service.entries.map(({ id: name, message, pageState }) => [name.slice(36), message, pageState]);

test("the state comes as the data that the page gave", async () => {
  const { delivery } = deliveryWith();
  const now = { lap: 2, cars: [{ x: 1.5 }, null] };
  const arrival = await delivery.send({ id: id(9), item: seenAt(now) }, false);
  assert.equal(arrival.status, "accepted");
  const [{ message, pageState } = assert.fail("Nothing came.")] = service.entries;
  assert.deepEqual(pageState, now);
  assert.match(message, /\nState: Lap 2\nThe data of its state go along as pageState\.$/);
  assert.deepEqual(errors, []);
});

test("a service that takes a comment and drops its state is noticed once", async () => {
  service.takes.state = "ignored";
  const { delivery } = deliveryWith();
  for (const number of [7, 8, 9]) {
    const arrival = await delivery.send({ id: id(number), item: seenAt({ lap: 2 }) }, false);
    assert.equal(arrival.status, "accepted");
  }
  assert.deepEqual(errors, [
    'https://example.org/v1/intake took a comment and did not answer "pageState": true, so the data of the state are lost there.',
  ]);
  assert.deepEqual(
    service.entries.map(({ message }) => message.split("\n").at(-1)),
    [
      "The data of its state go along as pageState.",
      "The data of its state are missing here.",
      "The data of its state are missing here.",
    ],
  );
});

test("a service that does not take the state gets the words and is told", async () => {
  service.takes.state = "refused";
  const { delivery } = deliveryWith();
  const arrival = await delivery.send({ id: id(9), item: seenAt({ lap: 2 }) }, false);
  assert.equal(arrival.status, "accepted");
  const [{ message, pageState } = assert.fail("Nothing came.")] = service.entries;
  assert.equal(pageState, undefined);
  assert.match(message, /\nState: Lap 2\nThe data of its state are missing here\.$/);
});

test("when the page is left, the words go first and a large state follows", async () => {
  const { delivery, parted } = deliveryWith();
  const now = { all: "x".repeat(70_000) };
  const one = { id: id(9), item: seenAt(now) };
  assert.equal(delivery.outlivesPage(one), true);
  service.faults.push("lost-answer");
  const left = await delivery.send(one, true);
  assert.equal(left.status, "unknown");
  assert.deepEqual([...parted], [id(9)]);
  const next = await delivery.send(one, false);
  assert.equal(next.status, "accepted");
  assert.equal(parted.size, 0);
  const [words, state, ...others] = came();
  assert.equal(others.length, 0);
  assert.match(String(words?.[1]), /\nThe data of its state follow in an entry of their own\.$/);
  const message = "State for comment 000000000001\nThe data of its state go along as pageState.";
  assert.deepEqual(state, ["-state", message, now]);
});

test("when the page is left, a small state goes with the words, before the pictures", async () => {
  const { delivery } = deliveryWith({ pictures: 1 });
  const item = seenAt({ lap: 2 }, { "sf:marked": id(71) });
  const arrival = await delivery.send({ id: id(9), item }, true);
  assert.equal(arrival.status, "accepted");
  const all = service.entries.map(({ id: name, pageState, attachments: pictures }) => [
    name.slice(36),
    pageState,
    pictures?.length,
  ]);
  assert.deepEqual(all, [
    ["", { lap: 2 }, undefined],
    ["-pictures", undefined, 1],
  ]);
});
