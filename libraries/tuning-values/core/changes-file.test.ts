import assert from "node:assert/strict";
import test from "node:test";

import changesExample from "../schemas/examples/changes.example.json" with { type: "json" };
import { changesOf } from "./changes-file.ts";
import { kites } from "./fixtures/fixture-values.ts";
import type { Changes } from "./generated/changes.ts";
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

test("the same changes as in the example of the format give the same file", (context) => {
  const example = changesExample as Changes;
  context.mock.timers.enable({ apis: ["Date"] });
  const book = new ValueBook([kites]);
  for (const { value, to, by, at } of example.changes) {
    context.mock.timers.setTime(Date.parse(at));
    book.by = by;
    book.set({ subject: example.subject, id: value }, to);
  }
  context.mock.timers.setTime(Date.parse(example.at));
  book.by = example.by;
  const { at, changes, ...rest } = changesOf(book, example);
  const withoutMilliseconds = (time: string): string => time.replace(".000Z", "Z");
  assert.deepEqual(
    {
      ...rest,
      at: withoutMilliseconds(at),
      changes: changes.map((change) => ({ ...change, at: withoutMilliseconds(change.at) })),
    },
    example,
  );
});
