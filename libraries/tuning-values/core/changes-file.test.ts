import assert from "node:assert/strict";
import test from "node:test";

import { changesOf } from "./changes-file.ts";
import { kites } from "./fixtures/fixture-values.ts";
import { ValueBook } from "./value-store.ts";

test("what was changed is written down with who, when and why", (context) => {
  context.mock.timers.enable({ apis: ["Date"] });
  const minutes = (count: number): void => context.mock.timers.setTime(count * 60_000);
  const book = new ValueBook([kites]);
  const asked = { subject: "kites", why: "sent" } as const;
  assert.deepEqual(changesOf(book, asked).changes, []);

  minutes(1);
  book.by = "friend";
  book.set({ subject: "kites", id: "windSpeed" }, 11.9);
  minutes(2);
  book.by = "owner";
  book.set({ subject: "kites", id: "gusts" }, false);
  minutes(3);
  assert.deepEqual(changesOf(book, asked), {
    format: "changes",
    version: 1,
    subject: "kites",
    at: "1970-01-01T00:03:00.000Z",
    by: "owner",
    why: "sent",
    changes: [
      { value: "windSpeed", from: 9, to: 11.9, by: "friend", at: "1970-01-01T00:01:00.000Z" },
      { value: "gusts", from: true, to: false, by: "owner", at: "1970-01-01T00:02:00.000Z" },
    ],
  });
});
