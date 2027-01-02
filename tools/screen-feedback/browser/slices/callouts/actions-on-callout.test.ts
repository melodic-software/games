import assert from "node:assert/strict";
import { test } from "node:test";

import type { PlaceState } from "#core/contracts.ts";

import { rowsFor } from "../../rows-for.ts";
import type { Connection, View } from "../../slice.ts";
import { actionsOnCallout } from "./actions-on-callout.ts";

const anchor = { getBoundingClientRect: () => ({}) as DOMRect };
const callout = { about: "callout", id: "b" } as const;
const connections: readonly Connection[] = ["connected", "reconnecting"];
const places: readonly (PlaceState | undefined)[] = [
  "shown",
  "hidden",
  "unsure",
  "gone",
  undefined,
];

for (const isExpanded of [true, false]) {
  for (const place of places) {
    for (const connection of connections) {
      const state = `${isExpanded ? "expanded" : "collapsed"}, ${place ?? "not looked for"}, ${connection}`;
      test(`the menu of a callout that is ${state}`, () => {
        const done: string[] = [];
        const act = (name: string) => (id: string) => void done.push(`${name} ${id}`);
        const actions = actionsOnCallout({
          calloutNow: (id) =>
            id === callout.id ? { name: "Callout B", letter: "B", isExpanded, place } : undefined,
          expand: act("expand"),
          collapse: act("collapse"),
          comment: act("comment on"),
          showPlace: act("show the place of"),
        });
        const view = { connection } as View;
        const rows = rowsFor(actions, callout, view, anchor);
        const canShow = place === "hidden" && connection === "connected";
        assert.deepEqual(
          rows.map(({ words }) => words),
          [
            isExpanded ? "Collapse" : "Expand",
            "Comment on callout B",
            ...(canShow ? ["Show the place"] : []),
          ],
        );
        for (const row of rows) {
          row.choose();
        }
        assert.deepEqual(done, [
          isExpanded ? "collapse b" : "expand b",
          "comment on b",
          ...(canShow ? ["show the place of b"] : []),
        ]);
        assert.deepEqual(rowsFor(actions, { ...callout, id: "gone" }, view, anchor), []);
        assert.deepEqual(
          actions.map((one) => one.nameOf?.(callout, view)),
          actions.map(() => "Callout B"),
        );
      });
    }
  }
}
