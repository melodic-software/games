import { suite, test } from "node:test";

import { serveLocally } from "@melodic-software/local-web-server";

import { newProfile } from "./fixtures/ordinary-browsers.ts";
import { pages } from "./fixtures/pages.ts";
import { serveWithTool } from "./fixtures/served-site.ts";

const rounds = 30;
const patienceMilliseconds = 15_000;

suite("goto in webkit", () => {
  for (const hasTool of [false, true]) {
    test(hasTool ? "with the tool" : "without the tool", { timeout: 600_000 }, async () => {
      for (let round = 0; round < rounds; round += 1) {
        await using cleanUp = new AsyncDisposableStack();
        const profile = await newProfile("webkit", cleanUp);
        let url = "";
        if (hasTool) {
          ({ url } = await serveWithTool(cleanUp));
        } else {
          const headers = { "content-type": "text/html", "content-security-policy": "" };
          const showPage = (): Response => new Response(pages["/page"], { headers });
          const server = cleanUp.use(
            await serveLocally({ port: 0, answers: { "GET /": showPage } }),
          );
          url = server.address;
        }
        for (const place of ["first", "second", "third"]) {
          const page = await profile.newPage();
          await page.goto(`${url}page`, { timeout: patienceMilliseconds }).catch((error) => {
            process.stderr.write(`SEEN round ${round}, ${place} page\n`);
            throw error;
          });
        }
      }
    });
  }
});
