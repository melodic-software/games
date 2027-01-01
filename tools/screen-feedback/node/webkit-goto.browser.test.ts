import assert from "node:assert/strict";
import { suite, test } from "node:test";

import { serveLocally } from "@melodic-software/local-web-server";

import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { pages } from "./fixtures/pages.ts";

const rounds = 30;
const patienceMilliseconds = 15_000;
const places = ["first", "second", "third"];

suite("goto in webkit", () => {
  for (const connection of ["keep-alive", "close"]) {
    test(`on a connection with ${connection}`, { timeout: 900_000 }, async () => {
      const hung: string[] = [];
      for (let round = 0; round < rounds; round += 1) {
        await using cleanUp = new AsyncDisposableStack();
        const profile = await newProfile("webkit", cleanUp);
        const headers = { "content-type": "text/html", "content-security-policy": "", connection };
        const showPage = (): Response => new Response(pages["/page"], { headers });
        const { address } = cleanUp.use(
          await serveLocally({ port: 0, answers: { "GET /": showPage } }),
        );
        for (const place of places) {
          const page = await profile.newPage();
          const came = await page.goto(`${address}page`, { timeout: patienceMilliseconds }).then(
            () => "came",
            () => "hung",
          );
          process.stderr.write(`SEEN load ${connection}, ${place} page ${came}\n`);
          if (came === "hung") {
            hung.push(`round ${round}, ${place} page`);
          }
        }
      }
      assert.deepEqual(hung, []);
    });
  }
});
