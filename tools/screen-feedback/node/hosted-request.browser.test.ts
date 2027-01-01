import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Page } from "playwright-core";

import { changedRequest } from "../core/fixtures/changed-request.ts";
import { goodTag, serveHosted, toolStands } from "./fixtures/hosted-site.ts";
import { kinds, newProfile, whyNot } from "./fixtures/ordinary-browsers.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const files = 'data-request="/visit.json" data-callouts="callouts.json" data-version';
const tag = goodTag.replace("data-version", files);
const visit = (title: string, more = {}): string => {
  const {
    steps: [first],
  } = changedRequest("guide", {});
  return JSON.stringify(changedRequest("guide", { steps: [{ ...first, title }], ...more }));
};
const callouts = JSON.stringify([{ selector: "#save", text: "This keeps the parcels" }]);

async function personAtTool(page: Page): Promise<Person> {
  await toolStands(page);
  return personAt(page);
}

for (const kind of kinds) {
  const here = { skip: whyNot(kind), timeout: 60_000 };
  suite(`a hosted page that asks by a file beside it in ${kind}`, () => {
    test("the person is asked once, and the answer arrives", here, async () => {
      await using cleanUp = new AsyncDisposableStack();
      const beside = { "/visit.json": visit("Join a table"), "/callouts.json": callouts };
      const { url, service } = await serveHosted(cleanUp, tag, beside);
      const page = await (await newProfile(kind, cleanUp)).newPage();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(`${url}/page`);
      const person = await personAtTool(page);
      await person.sees("Join a table");
      await person.sees("This keeps the parcels");
      await person.pressSlowly("Done");
      await person.pressSlowly("Send");
      await person.sees("Sent. Thank you.");
      await person.sees("This goes to the people who made this page.");
      assert.equal(await valueAtLast(async () => service.entries.length, 1), 1);
      const [said = ""] = service.entries[0]?.message.split("\n") ?? [];
      assert.deepEqual(JSON.parse(said), {
        isFinished: true,
        answers: [{ question: "join", answer: "done" }],
      });

      await page.reload();
      const again = await personAtTool(page);
      await again.sees("Sent. Thank you.");
      await again.sees("This keeps the parcels");
      await again.seesNoKey("Done");

      beside["/visit.json"] = visit("Find your seat", { id: "first-visit-2" });
      await page.reload();
      await (await personAtTool(page)).sees("Find your seat");
    });

    test(
      "a file with a mistake leaves the ordinary tool, and the console says where",
      here,
      async () => {
        await using cleanUp = new AsyncDisposableStack();
        const beside = {
          "/visit.json": visit("Join a table", { send: "never" }),
          "/callouts.json": callouts,
        };
        const { url } = await serveHosted(cleanUp, tag, beside);
        const page = await (await newProfile(kind, cleanUp)).newPage();
        const reported: string[] = [];
        page.on("pageerror", ({ message }) => reported.push(message));
        await page.goto(`${url}/page`);
        const person = await personAtTool(page);
        await person.seesKey("Point");
        assert.equal(await valueAtLast(async () => reported.length, 1), 1);
        assert.match(
          reported.join("\n"),
          /send: It is not one of the names here\. Allowed: together, at-once/,
        );

        beside["/visit.json"] = visit("Join a table", { tools: ["pencil"] });
        await page.reload();
        await (await personAtTool(page)).seesKey("Point");
        await valueAtLast(async () => reported.length, 2);
        assert.match(
          reported.at(-1) ?? "",
          /tools\[0\]: There is no tool "pencil"\. Allowed: point, rectangle, ellipse, arrow, pen\./,
        );
      },
    );
  });
}
