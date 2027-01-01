import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";

import type { Slice } from "../browser/slice.ts";
import { callouts } from "../browser/slices/callouts/callouts.ts";
import { files } from "../browser/slices/files/files.ts";
import { presence } from "../browser/slices/presence/presence.ts";
import { request } from "../browser/slices/request/request.ts";
import { thread } from "../browser/slices/thread/thread.ts";
import { version } from "../browser/slices/version/version.ts";
import { allRules } from "../core/settings.ts";
import { onceFrom } from "./fixtures/build-once.ts";
import { leftOut } from "./fixtures/left-out.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";

const classes: readonly (readonly [Slice, string])[] = [
  [presence, ".presence"],
  [thread, ".threads"],
  [files, ".all-files"],
  [version, ".version"],
  [request, ".request"],
  [callouts, ".callout"],
];

suite("parts", { skip: inBrowser.skip }, () => {
  const cleanUp = new AsyncDisposableStack();
  let loop: Loop;
  before(async () => {
    loop = await openLoop(cleanUp, [], onceFrom("../node/fixtures/driven-without-one.ts"));
  });
  after(() => cleanUp.disposeAsync());

  for (const [at, { name, gone }] of leftOut.entries()) {
    test(
      `without ${name} a comment gets its reply, and its styles are gone`,
      inBrowser,
      async () => {
        const page = await loop.open(`/next?without=${at}`);
        const person = await personAt(page);
        await person.seesKey("Collapse");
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
        const { comment, number } = batch.comments[0];
        const reply = { comment, status: "in-progress", text: "Measuring" } as const;
        await loop.ask({ word: "reply", replies: [reply] });
        await person.shows([String(number)]);
        const pin = await person.pinAt(String(number));
        await page.mouse.click(pin.x, pin.y);
        await person.sees("Measuring");

        const worn = await person.look((root) =>
          root.adoptedStyleSheets.flatMap(({ cssRules }) =>
            [...cssRules].map((rule) => (rule as CSSStyleRule).selectorText),
          ),
        );
        for (const [slice, selector] of classes) {
          assert.equal(worn.includes(selector), !gone.includes(slice), selector);
        }
        await loop.ask({ word: "clear" });
        const isWriting = async () => (await loop.ask({ word: "comments" })).isEditorOpen;
        assert.equal(await valueAtLast(isWriting, false), false);
      },
    );
  }

  test(
    "without the part that loads a new version its setting is not offered",
    inBrowser,
    async () => {
      const at = leftOut.findIndex(({ gone }) => gone.includes(version));
      const person = await personAt(await loop.open(`/next?without=${at}`));
      const titles = new Map(allRules.map(([name, { title }]) => [name, title]));
      await person.press("Settings");
      await person.sees(titles.get("theme") ?? "");
      const said = await person.look((root) => root.textContent);
      assert.equal(said.includes(titles.get("reload") ?? ""), false);
    },
  );
});
