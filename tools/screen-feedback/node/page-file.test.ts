import assert from "node:assert/strict";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";

import { readFromPage } from "./page-file.ts";
import type { Protocol } from "./protocol.ts";

test("a file that ends too early is refused", async () => {
  const answers: Record<string, unknown> = {
    "Runtime.evaluate": { result: { objectId: "1" } },
    "IO.resolveBlob": { uuid: "1" },
    "IO.read": { data: "ab", eof: true },
  };
  const protocol = { send: async (method: string) => answers[method] ?? {} } as Partial<Protocol>;
  const file = { contextId: 1, id: "a file", bytes: 3 };
  await assert.rejects(buffer(readFromPage(protocol as Protocol, file)), {
    reason: "file-unreadable",
  });
});
