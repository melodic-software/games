import assert from "node:assert/strict";
import { utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

import { ask, newFolder, serve, withNetwork } from "./fixtures/ask.ts";
import { fileAt } from "./index.ts";

const folder = newFolder();
const put = (name: string, content: string): void => writeFileSync(join(folder, name), content);

describe("one file", withNetwork, async () => {
  put("film.webm", "0123456789");
  const { address } = await serve({ "GET /": ({ rest }) => fileAt(join(folder, rest)) });

  test("Nobody could jump to a place in a film.", async () => {
    const parts: [string, number, string, string | undefined][] = [
      ["bytes=2-5", 206, "2345", "bytes 2-5/10"],
      ["bytes=7-", 206, "789", "bytes 7-9/10"],
      ["bytes=-3", 206, "789", "bytes 7-9/10"],
      ["bytes=-99", 206, "0123456789", "bytes 0-9/10"],
      ["bytes=8-99", 206, "89", "bytes 8-9/10"],
      ["bytes=10-", 416, "", "bytes */10"],
      ["bytes=5-2", 416, "", "bytes */10"],
      ["bytes=0-1,4-5", 200, "0123456789", undefined],
      ["lines=1-2", 200, "0123456789", undefined],
    ];
    for (const [range, status, text, told] of parts) {
      const answer = await ask(address, "/film.webm", { headers: { range } });
      assert.deepEqual(
        [answer.status, answer.text, answer.headers["content-range"]],
        [status, text, told],
        range,
      );
      assert.equal(Number(answer.headers["content-length"] ?? 0), text.length);
    }
    const { headers } = await ask(address, "/film.webm");
    assert.deepEqual([headers["accept-ranges"], headers["content-type"]], ["bytes", "video/webm"]);
  });

  test("a file that did not change is not sent again, and one that did is", async () => {
    put("map.png", "old");
    const { headers } = await ask(address, "/map.png");
    const mark = { "if-none-match": String(headers.etag) };
    assert.deepEqual(
      [(await ask(address, "/map.png", { headers: mark })).status, headers["cache-control"]],
      [304, "private, no-cache"],
    );
    const goesOn = { range: "bytes=1-", "if-range": String(headers.etag) };
    assert.equal((await ask(address, "/map.png", { headers: goesOn })).text, "ld");
    put("map.png", "new");
    utimesSync(join(folder, "map.png"), 1, 1);
    assert.equal((await ask(address, "/map.png", { headers: mark })).text, "new");
    assert.equal((await ask(address, "/map.png", { headers: goesOn })).text, "new");
  });

  test("A page inside somebody's folder ran as if it were ours.", async () => {
    const types = {
      "page.html": "text/plain; charset=utf-8",
      "script.js": "text/plain; charset=utf-8",
      "notes.md": "text/plain; charset=utf-8",
      "facts.json": "text/plain; charset=utf-8",
      "drawing.svg": "image/svg+xml",
      "photo.PNG": "image/png",
      unknown: "application/octet-stream",
    };
    for (const [name, type] of Object.entries(types)) {
      put(name, "<script>1</script>");
      const { headers } = await ask(address, `/${name}`);
      assert.equal(headers["content-type"], type);
      assert.match(headers["content-security-policy"] as string, /default-src 'none'.*sandbox/);
    }
  });

  test("an empty file, a folder and a missing file", async () => {
    put("empty.txt", "");
    const empty = await ask(address, "/empty.txt");
    assert.deepEqual([empty.status, empty.text], [200, ""]);
    assert.equal((await ask(address, "/")).status, 404);
    assert.equal((await ask(address, "/missing.png")).status, 404);
  });
});
