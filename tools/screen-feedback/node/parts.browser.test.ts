import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { settingsInUse } from "../browser/settings-in-use.ts";
import type { Slice } from "../browser/slice.ts";
import { callouts } from "../browser/slices/callouts/callouts.ts";
import { files } from "../browser/slices/files/files.ts";
import { presence } from "../browser/slices/presence/presence.ts";
import { thread } from "../browser/slices/thread/thread.ts";
import { version } from "../browser/slices/version/version.ts";
import { slicesWithAgent } from "../browser/slices.ts";
import { allRules } from "../core/settings.ts";
import { onceFrom } from "./fixtures/build-once.ts";
import { leftOut } from "./fixtures/left-out.ts";
import { type Loop, openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { byMouse, nowhere } from "./fixtures/ways.ts";
import { helpWith } from "./for-agent/help.ts";
import type { Request } from "./requests.ts";

const withoutOne = onceFrom("../node/fixtures/driven-without-one.ts");
const commands: readonly (readonly [Slice, Request])[] = [
  [callouts, { word: "callouts", callouts: [] }],
  [version, { word: "reload" }],
];
const classes: readonly (readonly [Slice, string])[] = [
  [presence, ".presence"],
  [thread, ".threads"],
  [files, ".all-files"],
  [version, ".version"],
  [callouts, ".callout"],
];
const settingsSaid = async ({ ask }: Loop): Promise<readonly string[]> =>
  Object.keys((await ask({ word: "settings" })).settings);

suite("parts", () => {
  for (const [at, { name, gone, slices }] of leftOut.entries()) {
    test(
      `without ${name} a comment gets its reply, and nothing promises it`,
      inBrowser,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const loop = await openLoop(cleanUp, [], withoutOne, slices);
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

        const help = helpWith(slices);
        for (const [slice, request] of commands) {
          const isGone = gone.includes(slice);
          assert.equal(help.includes(`screen-feedback ${request.word}`), !isGone, request.word);
          if (isGone) {
            await assert.rejects(loop.ask(request), /There is no/);
          }
        }
        const lost = settingsInUse(slicesWithAgent).filter(
          (one) => !settingsInUse(slices).includes(one),
        );
        const offered = await settingsSaid(loop);
        for (const setting of lost) {
          assert.equal(offered.includes(setting), false, setting);
          assert.equal(help.includes(`      ${setting} `), false, setting);
        }
        const worn = await person.look((root) =>
          root.adoptedStyleSheets.flatMap(({ cssRules }) =>
            [...cssRules].map((rule) => (rule as CSSStyleRule).selectorText),
          ),
        );
        for (const [slice, selector] of classes) {
          assert.equal(worn.includes(selector), !gone.includes(slice), selector);
        }
      },
    );
  }

  test(
    "without the part that loads a new version its setting is not offered",
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const at = leftOut.findIndex(({ gone }) => gone.includes(version));
      const { open } = await openLoop(cleanUp, [], withoutOne, leftOut[at]?.slices);
      const person = await personAt(await open(`/next?without=${at}`));
      await person.press("Settings");
      const titles = new Map(allRules.map(([name, { title }]) => [name, title]));
      await person.sees(titles.get("theme") ?? "");
      const said = await person.look((root) => root.textContent);
      assert.equal(said.includes(titles.get("reload") ?? ""), false);
    },
  );
});
