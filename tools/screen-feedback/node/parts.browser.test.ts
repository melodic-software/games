import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Slice } from "../browser/slice.ts";
import { callouts } from "../browser/slices/callouts/callouts.ts";
import { files } from "../browser/slices/files/files.ts";
import { presence } from "../browser/slices/presence/presence.ts";
import { version } from "../browser/slices/version/version.ts";
import { slicesWithAgent } from "../browser/slices.ts";
import { onceFrom } from "./fixtures/build-once.ts";
import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const withoutOne = onceFrom("../node/fixtures/driven-without-one.ts");
const classes: readonly (readonly [Slice, string])[] = [
  [presence, ".presence"],
  [files, ".all-files"],
  [version, ".version"],
  [callouts, ".callout"],
];
const nameOf = (one: Slice, at: number): string =>
  "name" in one && one.name ? one.name : `part ${at}`;

suite("parts", () => {
  for (const [at, gone] of slicesWithAgent.entries()) {
    test(
      `without ${nameOf(gone, at)} a comment gets its reply, and no style stays`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const loop = await openLoop(cleanUp, [], withoutOne);
        const page = await loop.open(`/next?without=${at}`);
        const person = await personAt(page);
        await page.keyboard.press("Alt+Shift+F");
        await person.mayMark();
        const corners = [
          { x: 60, y: 200 },
          { x: 160, y: 260 },
        ];
        await byMouse(page, corners, nowhere);
        await person.sees("Add");
        await person.write("Too narrow");
        await person.press("Send now");
        const [batch] = (await loop.ask({ word: "listen" })).batches;
        assert.equal(batch.comments[0].text, "Too narrow");
        await loop.ask({ word: "ack", batch: batch.id });
        const { comment } = batch.comments[0];
        const reply = { comment, status: "done", text: "Made it wider" } as const;
        await loop.ask({ word: "reply", replies: [reply] });
        await person.showsNumbers();
        const pin = await person.pinAt("1");
        await page.mouse.click(pin.x, pin.y);
        await person.sees("Made it wider");

        const worn = await person.look((root) =>
          root.adoptedStyleSheets.flatMap(({ cssRules }) =>
            [...cssRules].map((rule) => (rule as CSSStyleRule).selectorText),
          ),
        );
        for (const [slice, selector] of classes) {
          assert.equal(worn.includes(selector), slice !== gone, selector);
        }
      },
    );
  }
});
