import assert from "node:assert/strict";
import { appendFileSync, chmodSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import test, { describe } from "node:test";

import { ask, newFolder, serve, withNetwork } from "./fixtures/ask.ts";
import { fileAt, pageAt } from "./index.ts";

const plain = "text/plain; charset=utf-8";
const folder = newFolder();
const files = new Map<string, string>();
function put(name: string, content: string): string {
  const path = join(folder, name);
  writeFileSync(path, content);
  files.set(name, path);
  return path;
}

describe("one file", withNetwork, async () => {
  put("film.webm", "0123456789");
  const { address } = await serve({ "GET /": ({ rest }) => fileAt(files.get(rest)) });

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

  test("A long film held its line until all of it was sent.", async () => {
    const film = put("long.webm", "");
    truncateSync(film, 2_500_000);
    const ranges: string[] = [];
    for (const range of ["bytes=0-", "bytes=1000000-", "bytes=2000000-", "bytes=5-1999999"]) {
      const { status, headers, text } = await ask(address, "/long.webm", { headers: { range } });
      assert.deepEqual([status, Number(headers["content-length"])], [206, text.length]);
      ranges.push(String(headers["content-range"]));
    }
    assert.deepEqual(ranges, [
      "bytes 0-999999/2500000",
      "bytes 1000000-1999999/2500000",
      "bytes 2000000-2499999/2500000",
      "bytes 5-1999999/2500000",
    ]);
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
    const changed = put("map.png", "new");
    utimesSync(changed, 1, 1);
    assert.equal((await ask(address, "/map.png", { headers: mark })).text, "new");
    assert.equal((await ask(address, "/map.png", { headers: goesOn })).text, "new");
  });

  test("An anonymous file told its size or its date, and so which of two it is.", async () => {
    const content = "0123456789";
    const path = put("old.png", content);
    const own = await serve({ "GET /": () => fileAt(path, { isAnonymous: true }) });
    const asks = [{}, { method: "HEAD" }, { headers: { range: "bytes=2-5" } }];
    for (const given of asks) {
      const { status, text, headers } = await ask(own.address, "/", given);
      assert.deepEqual([status, text], [200, "method" in given ? "" : content]);
      assert.equal(headers["content-type"], "image/png");
      const { date: _now, ...others } = headers;
      assert.deepEqual(
        Object.keys(others).filter((name) => /etag|modified|length|range/.test(name)),
        [],
      );
    }
  });

  test("An anonymous page told its size or its date, or a browser kept it.", async () => {
    const path = put("old.html", "0123456789");
    const own = await serve({ "GET /": () => pageAt(path, { isAnonymous: true }) });
    const { text, headers } = await ask(own.address, "/");
    assert.deepEqual(
      [text, headers["content-type"], headers["cache-control"]],
      ["0123456789", "text/html; charset=utf-8", "no-store"],
    );
    const names = Object.keys(headers).filter((name) => /etag|modified|length|range/.test(name));
    assert.deepEqual(names, []);
  });

  test("An anonymous film told its date, or nobody could jump to a place in it.", async () => {
    const path = put("old.webm", "0123456789");
    const own = await serve({ "GET /": () => fileAt(path, { isAnonymous: true }) });
    const headers = { range: "bytes=2-5", "if-none-match": "x" };
    const part = await ask(own.address, "/", { headers });
    assert.deepEqual(
      [part.status, part.text, part.headers["content-range"]],
      [206, "2345", "bytes 2-5/10"],
    );
    for (const given of [{}, { method: "HEAD" }, { headers }]) {
      const names = Object.keys((await ask(own.address, "/", given)).headers);
      assert.deepEqual(
        names.filter((name) => /etag|modified/.test(name)),
        [],
      );
    }
  });

  test("A page inside somebody's folder ran as if it were ours.", async () => {
    const types = {
      "page.html": plain,
      "script.js": plain,
      "notes.md": plain,
      "facts.json": plain,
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

  test("A film that was still being made arrived longer than it was told.", async () => {
    const film = put("growing.webm", "");
    const size = 30_000_000;
    truncateSync(film, size);
    const { port, host } = new URL(address);
    const line = connect(Number(port), "127.0.0.1");
    line.write(`GET /growing.webm HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
    let bytes = 0;
    for await (const piece of line) {
      if (bytes === 0) {
        appendFileSync(film, "x".repeat(100));
        bytes -= piece.indexOf("\r\n\r\n") + 4;
      }
      bytes += piece.length;
    }
    assert.equal(bytes, size);
  });

  test("A file that may not be opened ended the line without a word.", async (context) => {
    const closing = put("closed.png", "1");
    chmodSync(closing, 0);
    if (await readFile(closing).then(Boolean, () => false)) {
      context.skip("Whoever runs this may open every file");
      return;
    }
    const warned = context.mock.method(process, "emitWarning", () => undefined);
    const closed = await ask(address, "/closed.png");
    assert.deepEqual([closed.status, closed.headers["content-type"]], [500, plain]);
    assert.match(closed.text, /did not work/);
    assert.match(String(warned.mock.calls[0]?.arguments[0]), /EACCES.*closed\.png/);

    for (const name of ["hidden.png", "hidden.webm"]) {
      const path = put(name, "1");
      chmodSync(path, 0);
      const own = await serve({ "GET /": () => fileAt(path, { isAnonymous: true }) });
      assert.equal((await ask(own.address, "/")).status, 500);
      const told = String(warned.mock.calls.at(-1)?.arguments[0]);
      assert.match(told, /EACCES/);
      assert.doesNotMatch(told, /hidden\.|local-server-/, "an anonymous file is not named");
    }
  });

  test("an empty file, a folder and a missing file", async () => {
    put("empty.txt", "");
    const empty = await ask(address, "/empty.txt");
    assert.deepEqual([empty.status, empty.text], [200, ""]);
    files.set("folder", folder);
    files.set("gone.png", join(folder, "gone.png"));
    assert.equal((await ask(address, "/folder")).status, 404);
    assert.equal((await ask(address, "/gone.png")).status, 404);
    assert.equal((await ask(address, "/missing.png")).status, 404);
  });
});
