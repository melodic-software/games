import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import type { Attached } from "../browser/deliveries/attach.ts";
import { intake } from "../browser/deliveries/intake.ts";
import { partedIn } from "../browser/storage/on-the-way.ts";
import { patienceMilliseconds } from "../core/deliver.ts";
import { newAttachment, withAttachment } from "../core/files.ts";
import { comment, id } from "../core/fixtures/conversation.ts";
import { smallService } from "./fixtures/small-service.ts";

const { fetch } = globalThis;
afterEach(() => {
  globalThis.fetch = fetch;
});
const onePixel =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const picture = (filename: string, mimeType: string, bytesBase64 = onePixel) => ({
  filename,
  mimeType,
  bytesBase64,
});
const withPicture = (number: number) =>
  withAttachment(
    comment(number, "Wider"),
    newAttachment(id(number + 10), { name: "a.png", type: "image/png" }),
  );

function openIntake(name: string, attachments: Attached["attachments"]) {
  const service = smallService();
  globalThis.fetch = async (_url, init) => {
    const answer = service.answer(String(init?.body)) ?? assert.fail("It always answers.");
    return new Response(answer.body, answer);
  };
  const { send } = intake(
    { endpoint: "http://service/", repository: "example/app", kind: "new-issue" },
    { attach: async () => ({ attachments, leftOut: 0 }), parted: partedIn(name) },
  );
  return { service, send };
}

test("a format that the service refuses does not keep the other pictures back", async () => {
  const { service, send } = openIntake("formats", [
    picture("picture-1.heic", "image/heic"),
    picture("picture-2.png", "image/png"),
  ]);
  for (const [number, isLeaving] of [
    [1, false],
    [2, true],
  ] as const) {
    const arrival = await send({ id: id(number), item: withPicture(number) }, isLeaving);
    assert.deepEqual(arrival, { status: "accepted", hasLeftOut: true });
    const { message, attachments } = service.entries.at(-1) ?? assert.fail("Nothing came.");
    assert.deepEqual(
      attachments?.map(({ filename }) => filename),
      ["picture-2.png"],
    );
    assert.match(message, /\nPictures that are missing here: 1$/);
  }
});

test("large pictures have more time on a slow line", async (t) => {
  const timeout = t.mock.method(AbortSignal, "timeout", () => new AbortController().signal);
  const { send } = openIntake("slow", [picture("picture-1.png", "image/png", "A".repeat(2 ** 23))]);
  await send({ id: id(1), item: withPicture(1) }, true);
  const [words = 0, pictures = 0] = timeout.mock.calls.map(({ arguments: [time] }) => Number(time));
  assert.equal(words, patienceMilliseconds);
  assert.ok(pictures > 4 * patienceMilliseconds, `${pictures} ms`);
});
