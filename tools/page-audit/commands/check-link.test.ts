import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { chromiumForAll, scratch, withChromium } from "../node/fixtures/try-page.ts";
import { type Given, run } from "./check-link.ts";

const icon = '<link rel="icon" href="data:,">';
const pages: Readonly<Record<string, string>> = {
  "/good": "<h1>Harbor</h1><script>new EventSource('/news')</script>",
  "/late":
    "<script>setTimeout(() => document.documentElement.dataset.ready = '', 2500)</script><h1>Harbor</h1>",
  "/late-files": "<script>setTimeout(() => fetch('/slow-missing'), 300)</script>",
  "/page-error": "<script>throw new Error('The ship has no engine')</script>",
  "/failed-file": "<img src='/missing.png' alt=''>",
  "/failed-film": "<video src='/missing.mp4'></video>",
  "/console-error": "<script>console.error('The harbor is closed')</script>",
  "/endless": "<script>fetch('/never')</script>",
};
const server = createServer(({ url = "" }, response) => {
  const page = pages[url];
  if (page) {
    response.setHeader("content-type", "text/html").end(`<!doctype html>${icon}${page}`);
  } else if (url === "/news") {
    response.writeHead(200, { "content-type": "text/event-stream" }).write(": open\n\n");
  } else if (url === "/slow-missing") {
    setTimeout(() => response.writeHead(404).end(), 1500);
  } else if (url !== "/never") {
    response.writeHead(404).end("Not found");
  }
});
let address = "";
if (!withChromium.skip) {
  await once(server.listen(0, "127.0.0.1"), "listening");
  address = `http://localhost:${(server.address() as AddressInfo).port}`;
}
after(() => {
  server.close();
  server.closeAllConnections();
});

const check = (page: string, more: Partial<Given> = {}) =>
  run({
    url: address + page,
    folder: join(scratch, "links", page),
    size: "800x600",
    patience: 30,
    browser: chromiumForAll,
    ...more,
  });

const faults = {
  "/page-error": /The ship has no engine/,
  "/failed-file": /404.*missing\.png/,
  "/failed-film": /404.*missing\.mp4/,
  "/late-files": /404.*slow-missing/,
  "/console-error": /The harbor is closed/,
  "/nowhere": /404.*nowhere/,
};

describe("a link that somebody will open", { concurrency: 10, ...withChromium }, () => {
  test("a page without a fault gives its link and one picture", async () => {
    const { link, picture, errors } = await check("/good");
    assert.deepEqual(errors, []);
    assert.equal(link, `${address}/good`);
    assert.ok(picture && existsSync(picture));
  });

  test("a page that says when it is ready is waited for", async () => {
    const ready = "html[data-ready]";
    const [late, never] = await Promise.all([
      check("/late", { ready }),
      check("/good", { ready, folder: join(scratch, "links/never"), patience: 3 }),
    ]);
    assert.equal(late.link, `${address}/late`);
    assert.equal(never.link, undefined);
    assert.match(never.errors.join(), /not ready after 3 seconds/);
  });

  for (const [page, words] of Object.entries(faults)) {
    test(`Somebody was given the link of a broken page: ${page}.`, async () => {
      const { link, errors } = await check(page);
      assert.equal(link, undefined);
      assert.match(errors.join("\n"), words);
    });
  }

  test("a page that never comes to rest is told with the file it waits for", async () => {
    const { link, picture, errors } = await check("/endless", { patience: 4 });
    assert.equal(link, undefined);
    assert.match(errors.join(), /still loading after 4 seconds: .*never/);
    assert.ok(picture && existsSync(picture), "somebody can see how far it came");
  });

  test("a server that is not there gives no link", async () => {
    const { link, picture, errors } = await check("", { url: "http://localhost:1/", patience: 3 });
    assert.deepEqual([link, picture], [undefined, undefined]);
    assert.match(errors.join(), /its server is running/);
  });
});
