import assert from "node:assert/strict";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import test, { describe } from "node:test";

import { ask, ownPage, serve, withNetwork } from "./fixtures/ask.ts";
import { Refusal } from "./http-error.ts";
import { refuseStrangers } from "./same-origin.ts";

const own = (address: string, more: Record<string, string> = {}) => ({
  method: "POST",
  headers: { ...ownPage(address), ...more },
  body: "{}",
});

async function openCounter(openToAll: string[] = []) {
  const did: unknown[] = [];
  const { address } = await serve(
    {
      "GET /secret": () => ({ secret: "harbor" }),
      "GET /open.js": () => new Response("1", { headers: { "content-type": "text/javascript" } }),
      "POST /act": ({ sent }) => did.push(sent),
      "PUT /act": ({ sent }) => did.push(sent),
    },
    { openToAll, largestBytes: 1_000 },
  );
  return { address, did, port: new URL(address).port };
}

describe("somebody else in the same browser", withNetwork, () => {
  test("Another page sent something, and it was done.", async () => {
    const { address, did, port } = await openCounter();
    const strangers: Record<string, string>[] = [
      { origin: "http://elsewhere.example" },
      { origin: "http://localhost:1" },
      { origin: `http://localhost:${port}` },
      { origin: `https://127.0.0.1:${port}` },
      { origin: `http://127.0.0.1:${port}.elsewhere.example` },
      { origin: "null" },
      { origin: "" },
      { "sec-fetch-site": "same-site" },
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "none" },
    ];
    for (const different of strangers) {
      const { status, headers } = await ask(address, "/act", own(address, different));
      assert.equal(status, 403, JSON.stringify(different));
      assert.equal(headers["access-control-allow-origin"], undefined);
    }
    const { origin: _origin, ...silent } = ownPage(address);
    const withoutOrigin = await ask(address, "/act", { ...own(address), headers: silent });
    assert.equal(withoutOrigin.status, 403);
    assert.deepEqual(did, []);
    assert.equal((await ask(address, "/act", own(address))).status, 200);
    assert.deepEqual(did, [{}]);
  });

  test("A form of another site was taken for our page.", async () => {
    const { address, did } = await openCounter();
    for (const type of [
      "text/plain",
      "text/plain; application/json",
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "",
    ]) {
      const { status } = await ask(address, "/act", own(address, { "content-type": type }));
      assert.equal(status, 415, type);
    }
    assert.deepEqual(did, []);
    const withLetters = own(address, { "content-type": "Application/JSON; charset=utf-8" });
    assert.equal((await ask(address, "/act", withLetters)).status, 200);
  });

  test("Another page was allowed to ask first, and then to send.", async () => {
    const { address } = await openCounter();
    const { status, headers } = await ask(address, "/act", {
      method: "OPTIONS",
      headers: {
        origin: "http://elsewhere.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });
    assert.equal(status, 403);
    assert.deepEqual(
      Object.keys(headers).filter((name) => name.startsWith("access-control")),
      [],
    );
  });

  test("Another page put something from here into itself.", async () => {
    const { address } = await openCounter();
    const link = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
    const reads: [Record<string, string>, number][] = [
      [{}, 200],
      [{ "sec-fetch-site": "none", ...link }, 200],
      [{ "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors" }, 200],
      [{ "sec-fetch-site": "cross-site", ...link }, 200],
      [{ "sec-fetch-site": "cross-site", ...link, "sec-fetch-dest": "iframe" }, 403],
      [{ "sec-fetch-site": "same-site", "sec-fetch-mode": "no-cors" }, 403],
      [{ "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" }, 403],
      [{ origin: "http://elsewhere.example" }, 403],
      [{ origin: "null" }, 403],
      [{ origin: "null", "sec-fetch-site": "none", ...link }, 403],
    ];
    for (const [headers, expected] of reads) {
      const { status, text } = await ask(address, "/secret", { headers });
      assert.equal(status, expected, JSON.stringify(headers));
      assert.equal(text.includes("harbor"), expected === 200);
    }
  });

  test("Nothing says whether an address exists here.", async () => {
    const { address } = await openCounter();
    const headers = { "sec-fetch-site": "cross-site" };
    const answers = await Promise.all(
      ["/secret", "/nothing", "/%zz"].map((path) => ask(address, path, { headers })),
    );
    assert.deepEqual(
      answers.map(({ status, text }) => [status, text]),
      Array(3).fill([403, "Open the page itself."]),
    );
  });
});

describe("another name for this computer", withNetwork, () => {
  test("A site let its own name point to here, and read as if it were ours.", async () => {
    const { address, did, port } = await openCounter(["/open.js"]);
    for (const host of [
      `elsewhere.example:${port}`,
      `localhost.elsewhere.example:${port}`,
      `localhost:${port}.elsewhere.example`,
      `sub.localhost:${port}`,
      `0.0.0.0:${port}`,
      `localhost:${Number(port) + 1}`,
      "localhost",
    ]) {
      const origin = `http://${host}`;
      const sent = own(address, { host, origin });
      const answers = await Promise.all([
        ask(address, "/secret", { headers: { host } }),
        ask(address, "/open.js", { headers: { host } }),
        ask(address, "/act", sent),
      ]);
      assert.deepEqual(
        answers.map(({ status }) => status),
        [403, 403, 403],
        host,
      );
    }
    assert.deepEqual(did, []);
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`]) {
      assert.equal((await ask(address, "/secret", { headers: { host } })).status, 200);
    }
  });

  test("A page with a name answers to that name, and to no other below .localhost", async () => {
    const { address } = await serve({ "GET /secret": () => "harbor" }, { name: "kites" });
    const { port } = new URL(address);
    assert.equal((await ask(address, "/secret")).status, 200);
    for (const name of ["sub.kites", "lamps"]) {
      const headers = { host: `${name}.localhost:${port}` };
      assert.equal((await ask(address, "/secret", { headers })).status, 403, name);
    }
  });

  test("A whole address in the first line went around the name.", async () => {
    const { address, port } = await openCounter();
    const whole = await ask(address, `http://localhost:${port}/secret`);
    assert.equal(whole.status, 404);
    const doubled = await ask(address, "//elsewhere.example/secret");
    assert.equal(doubled.status, 404);
    const nameless = connect(Number(port), "127.0.0.1").end("GET /secret HTTP/1.0\r\n\r\n");
    assert.match(await text(nameless), /^HTTP\/1\.1 403/);
  });

  test("Another computer in the same network got an answer.", async (context) => {
    const { address, port } = await openCounter();
    const outside = Object.values(networkInterfaces())
      .flatMap((all) => all ?? [])
      .find(({ internal, family }) => !internal && family === "IPv4")?.address;
    if (outside) {
      await assert.rejects(fetch(`http://${outside}:${port}/secret`));
    } else {
      context.diagnostic("This computer has no network, so only the rule itself was tried.");
    }
    assert.ok(address);
    const from =
      (remoteAddress: string, name = "localhost") =>
      () =>
        refuseStrangers(
          {
            method: "GET",
            headers: { host: `${name}:80` },
            socket: { remoteAddress, localPort: 80 } as never,
          },
          {},
        );
    for (const stranger of ["192.168.1.7", "10.127.0.1", "::ffff:10.0.0.1", "fe80::1", ""]) {
      assert.throws(from(stranger), Refusal, stranger);
    }
    for (const here of ["127.0.0.1", "127.0.0.53", "::1", "::ffff:127.0.0.1"]) {
      assert.doesNotThrow(from(here), here);
    }
    assert.doesNotThrow(from("::1", "[::1]"), "Vite can listen there");
  });
});

describe("a file that all may read", withNetwork, () => {
  test("only this one, and only to read", async () => {
    const { address, did } = await openCounter(["/open.js", "/act"]);
    const headers = { origin: "http://localhost:1", "sec-fetch-site": "same-site" };
    const open = await ask(address, "/open.js", { headers });
    assert.deepEqual(
      [
        open.status,
        open.headers["access-control-allow-origin"],
        open.headers["cross-origin-resource-policy"],
      ],
      [200, "*", "cross-origin"],
    );
    assert.equal((await ask(address, "/secret", { headers })).status, 403);
    assert.equal((await ask(address, "/open.js/../secret", { headers })).status, 403);
    assert.equal((await ask(address, "/act", own(address, headers))).status, 403);
    assert.deepEqual(did, []);
  });
});

describe("too much", withNetwork, () => {
  const large = (size: number): string => JSON.stringify("x".repeat(size));

  test("two million bytes fit, unless somebody says otherwise", async () => {
    const { address } = await serve({ "POST /act": () => "done" });
    const statuses = [1_999_998, 1_999_999].map(async (size) => {
      const { status } = await ask(address, "/act", { ...own(address), body: large(size) });
      return status;
    });
    assert.deepEqual(await Promise.all(statuses), [200, 413]);
  });

  test("A page sent more than fits, and learned no reason.", async () => {
    const { address, did } = await openCounter();
    const inPieces = Readable.from(Array(20).fill(large(1_000)));
    for (const body of [large(1_000), large(5_000_000), inPieces]) {
      const { status, text } = await ask(address, "/act", { ...own(address), body });
      assert.deepEqual([status, text], [413, "This is too long to send."]);
    }
    assert.deepEqual(did, []);
    assert.equal((await ask(address, "/act", { ...own(address), body: large(900) })).status, 200);
  });

  test("What was too much filled the memory.", async () => {
    const { address } = await openCounter();
    const megabyte = Buffer.alloc(1_000_000, "x");
    let most = 0;
    function* pieces() {
      for (let sent = 0; sent < 400; sent += 1) {
        most = Math.max(most, process.memoryUsage().arrayBuffers);
        yield megabyte;
      }
    }
    const { status } = await ask(address, "/act", {
      ...own(address),
      body: Readable.from(pieces()),
    });
    assert.equal(status, 413);
    assert.ok(most < 200_000_000, `${most} bytes were held at once`);
  });

  test("A stranger went on sending, and we went on listening.", async () => {
    const { port } = await openCounter();
    const line = connect(Number(port), "127.0.0.1");
    line.on("error", () => undefined);
    line.write(
      `POST /act HTTP/1.1\r\nHost: localhost:${port}\r\nOrigin: http://elsewhere.example\r\nContent-Type: application/json\r\nContent-Length: 1000000000\r\n\r\n`,
    );
    const piece = Buffer.alloc(64_000, "x");
    let said = "";
    line.on("data", (text) => {
      said += text;
    });
    const sending = setInterval(() => line.write(piece), 1);
    await new Promise((resolve) => line.once("close", resolve));
    clearInterval(sending);
    assert.match(said, /^HTTP\/1\.1 403/);
    assert.ok(line.bytesWritten < 100_000_000);
  });
});
