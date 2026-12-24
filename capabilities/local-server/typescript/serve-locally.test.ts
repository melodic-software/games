import assert from "node:assert/strict";
import { once } from "node:events";
import { join } from "node:path";
import test, { describe } from "node:test";

import { ask, ownPage, serve, withNetwork } from "./fixtures/ask.ts";
import { fileAt, Refusal, serveLocally } from "./index.ts";

describe("answers", withNetwork, () => {
  test("the longest address wins, and one with a slash takes what lies below", async () => {
    const say =
      (name: string) =>
      ({ rest }: { rest: string }) =>
        `${name}:${rest}`;
    const { address } = await serve({
      "GET /": say("all"),
      "GET /kites/": say("kites"),
      "GET /kites/red/": say("red"),
      "GET /kites": say("list"),
    });
    const heard = await Promise.all(
      ["/", "/lamp", "/kites", "/kites/", "/kites/3/a%20b?x=1", "/kites/red/7"].map(async (path) =>
        JSON.parse((await ask(address, path)).text),
      ),
    );
    assert.deepEqual(heard, ["all:", "all:lamp", "list:", "kites:", "kites:3/a b", "red:7"]);
  });

  test("An answer looked outside its folder, because the rest of an address led there.", async () => {
    const rests: string[] = [];
    const { address } = await serve({ "GET /files/": ({ rest }) => rests.push(rest) });
    const out = ["..%2fkeys", "%2e%2e%2fkeys", "a/..%2f..%2fkeys", "..%5ckeys", "a%00.png", "%zz"];
    for (const rest of out) {
      assert.equal((await ask(address, `/files/${rest}`)).status, 404, rest);
    }
    assert.equal((await ask(address, "/files/a..b/...")).status, 200);
    assert.deepEqual(rests, ["a..b/..."]);
  });

  test("a value is sent as JSON, a Response as it is, and undefined is not there", async () => {
    const { address } = await serve({
      "GET /value": ({ query }) => ({ width: Number(query.get("width")) }),
      "GET /null": () => null,
      "GET /moved": () => new Response(null, { status: 302, headers: { location: "/value" } }),
      "GET /missing": () => undefined,
      "POST /echo": ({ sent }) => ({ sent }),
    });
    const value = await ask(address, "/value?width=12");
    assert.deepEqual(
      [value.text, value.headers["content-type"]],
      ['{"width":12}', "application/json"],
    );
    assert.equal((await ask(address, "/null")).text, "null");
    const moved = await ask(address, "/moved");
    assert.deepEqual([moved.status, moved.headers.location], [302, "/value"]);
    for (const path of ["/missing", "/never", "/value/below"]) {
      assert.equal((await ask(address, path)).status, 404, path);
    }
    const post = { method: "POST", headers: ownPage(address) };
    assert.equal(
      (await ask(address, "/echo", { ...post, body: '{"a":1}' })).text,
      '{"sent":{"a":1}}',
    );
    assert.equal((await ask(address, "/echo", post)).text, "{}");
    assert.equal((await ask(address, "/echo", { ...post, body: "{" })).status, 400);
  });

  test("The reason of a fault told a page where a file lies.", async (context) => {
    const { address } = await serve({
      "GET /no": () => {
        throw new Refusal("The map is still drying.", 409);
      },
      "GET /fault": () => {
        throw new Error("ENOENT: /somewhere/secret-harbor");
      },
    });
    const no = await ask(address, "/no");
    assert.deepEqual([no.status, no.text], [409, "The map is still drying."]);
    const warned = context.mock.method(process, "emitWarning", () => undefined);
    const fault = await ask(address, "/fault");
    assert.equal(fault.status, 500);
    assert.doesNotMatch(fault.text, /harbor/);
    assert.match(String(warned.mock.calls[0]?.arguments[0]), /secret-harbor/);
  });

  test("what comes back runs nothing, unless its answer says so itself", async () => {
    const rules = "default-src 'self'";
    const { address } = await serve({
      "GET /plain": () =>
        new Response("<script>1</script>", { headers: { "content-type": "text/html" } }),
      "GET /own": () => new Response("", { headers: { "content-security-policy": rules } }),
    });
    const { headers } = await ask(address, "/plain");
    assert.match(headers["content-security-policy"] as string, /default-src 'none'.*sandbox/);
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.equal(headers["x-frame-options"], "DENY");
    assert.equal(headers["cross-origin-resource-policy"], "same-origin");
    assert.equal(headers["cache-control"], "no-store");
    assert.equal((await ask(address, "/own")).headers["content-security-policy"], rules);
  });
});

describe("beginning and end", withNetwork, () => {
  test("A second program at the same port ended without a reason.", async () => {
    const { address } = await serve({});
    const port = Number(new URL(address).port);
    await assert.rejects(serveLocally({ port, answers: {} }), {
      message: `Something runs at port ${port} already. Open it, or choose another port.`,
    });
  });

  test("The last answer never arrived, because the program had ended.", async () => {
    const finished = Promise.withResolvers<void>();
    const server = await serveLocally({
      port: 0,
      answers: {
        "POST /finish": async () => {
          finished.resolve();
          await new Promise((resolve) => setTimeout(resolve, 50));
          return { isFinished: true };
        },
      },
    });
    const { address } = server;
    const last = ask(address, "/finish", { method: "POST", headers: ownPage(address) });
    await finished.promise;
    await server[Symbol.asyncDispose]();
    assert.equal((await last).text, '{"isFinished":true}');
    await assert.rejects(ask(address, "/finish"), "the port is free again");
    await server[Symbol.asyncDispose]();
  });

  test("A page that listens for news kept the program from ending.", async () => {
    let isLeft = false;
    const server = await serveLocally({
      port: 0,
      answers: {
        "GET /news": () =>
          new Response(
            new ReadableStream({
              start: (line) => line.enqueue(new TextEncoder().encode("data: first\n\n")),
              cancel: () => {
                isLeft = true;
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
      },
    });
    const news = await fetch(`${server.address}news`);
    const reader = news.body?.getReader();
    assert.match(new TextDecoder().decode((await reader?.read())?.value), /first/);
    await server[Symbol.asyncDispose]();
    await assert.rejects(async () => reader?.read());
    assert.equal(isLeft, true);
  });

  test("Somebody who left in the middle of a film was reported as a fault.", async (context) => {
    const warned = context.mock.method(process, "emitWarning", () => undefined);
    const { address } = await serve({
      "GET /film": () => fileAt(process.execPath),
      "GET /fixture": () => fileAt(join(import.meta.dirname, "index.ts")),
    });
    const leaving = new AbortController();
    const film = await fetch(`${address}film`, { signal: leaving.signal });
    leaving.abort();
    await film.arrayBuffer().catch(() => undefined);
    await once(process, "nothing", { signal: AbortSignal.timeout(100) }).catch(() => undefined);
    assert.equal(warned.mock.callCount(), 0);
    assert.equal((await ask(address, "/fixture")).status, 200);
  });
});
