import assert from "node:assert/strict";
import test from "node:test";

import { filesOf, newAttachment, withAttachment, withoutFiles } from "./files.ts";
import { comment, id, snapshot, target } from "./fixtures/conversation.ts";

test("removing one file leaves the other pictures of a snapshot", () => {
  const state = { ...snapshot(40), "sf:unmarked": id(70), "sf:marked": id(71) };
  const file = newAttachment(id(72), { name: "list.csv", type: "text/csv" });
  const pictured = withAttachment(
    comment(1, "Wider", { target: [{ ...target(31), state }] }),
    file,
  );
  for (const [gone, left] of [
    [id(72), [id(70), id(71)]],
    [id(70), [id(72), id(71)]],
    [id(71), [id(72), id(70)]],
  ] as const) {
    assert.deepEqual(filesOf(withoutFiles(pictured, { has: (one) => one === gone })), left, gone);
  }
});

test("a file that arrives is no longer missing, and the others still are", () => {
  const file = newAttachment(id(72), { name: "list.csv", type: "text/csv" });
  for (const [missing, still] of [
    [["list.csv", "notes.txt"], ["notes.txt"]],
    [["list.csv"], undefined],
    [
      ["list.csv", "notes.txt", "list.csv"],
      ["notes.txt", "list.csv"],
    ],
  ] as const) {
    const waiting = comment(1, "Wider", { "sf:missingFiles": [missing[0], ...missing.slice(1)] });
    const arrived = withAttachment(waiting, file);
    assert.deepEqual(arrived["sf:missingFiles"], still);
    assert.equal("sf:missingFiles" in arrived, still !== undefined);
  }
});
