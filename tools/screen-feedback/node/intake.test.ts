import assert from "node:assert/strict";
import { test } from "node:test";

import { intake } from "../browser/deliveries/intake.ts";
import { partedIn } from "../browser/storage/on-the-way.ts";
import { patienceMilliseconds } from "../core/deliver.ts";
import { newAttachment, withAttachment } from "../core/files.ts";
import { comment, id } from "../core/fixtures/conversation.ts";

test("large pictures have more time on a slow line", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  const timeout = t.mock.method(AbortSignal, "timeout", () => new AbortController().signal);
  const large = {
    filename: "picture-1.png",
    mimeType: "image/png",
    bytesBase64: "A".repeat(2 ** 23),
  };
  const { send } = intake(
    { endpoint: "http://service/", repository: "example/app", kind: "new-issue" },
    { attach: async () => ({ attachments: [large], leftOut: 0 }), parted: partedIn("slow") },
  );
  const file = newAttachment(id(2), { name: "a.png", type: "image/png" });
  await send({ id: id(1), item: withAttachment(comment(1, "Wider"), file) }, true);
  const [words = 0, pictures = 0] = timeout.mock.calls.map(({ arguments: [time] }) => Number(time));
  assert.equal(words, patienceMilliseconds);
  assert.ok(pictures > 4 * patienceMilliseconds, `${pictures} ms`);
});
