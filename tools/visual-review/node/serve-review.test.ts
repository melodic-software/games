import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { makeFolders } from "./fixtures/two-folders.ts";
import { serveReview } from "./serve-review.ts";

test("a picture is shown as it was at the start, whatever its name is", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { before, after } = makeFolders(cleanUp);
  writeFileSync(join(after, "door 100% new.svg"), "<svg/>");
  const { server, review } = await serveReview({
    before,
    after,
    title: "Door",
    captions: [],
    port: 0,
    feedback: {},
  });
  cleanUp.use(server);
  writeFileSync(join(after, "door.svg"), "changed");
  rmSync(before, { recursive: true });
  const addresses = review.changes.flatMap(({ pairs }) =>
    pairs.flatMap((pair) => [pair.before ?? [], pair.after ?? []].flat()),
  );
  const answers = await Promise.all(
    addresses.map(async (address) => {
      const answer = await fetch(new URL(address, server.address));
      return [answer.status, answer.headers.get("content-type"), (await answer.text()).slice(0, 4)];
    }),
  );
  assert.equal(addresses.length, 8);
  assert.deepEqual(
    answers,
    addresses.map(() => [200, "image/svg+xml", "<svg"]),
  );
});
