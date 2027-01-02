import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:http";
import { type AddressInfo, Server } from "node:net";
import { join } from "node:path";
import test, { describe } from "node:test";
import { setTimeout } from "node:timers/promises";

import { ask, ownPage, serve, withNetwork } from "./fixtures/ask.ts";
import { type Answer, fileAt, Refusal, sendAnswer, serveLocally } from "./index.ts";

function openNews(source: UnderlyingDefaultSource = {}) {
  let isLeft = false;
  const news = new ReadableStream({
    ...source,
    cancel: () => {
      isLeft = true;
    },
  });
  return { news, isLeft: () => isLeft };
}

describe("answers", withNetwork, () => {
  test("a server that already runs hands on what it does not answer itself, under the same rules", async (t) => {
    const answers = { "GET /kites/": ({ rest }: { rest: string }) => ({ rest }) };
    const server = createServer((request, response) => {
      if (request.url === "/own") {
        response.end("own");
      } else {
        void sendAnswer({ answers }, request, response);
      }
    }).listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const address = `http://127.0.0.1:${port}/`;
    assert.equal((await ask(address, "/own")).text, "own");
    assert.equal((await ask(address, "/kites/red")).text, '{"rest":"red"}');
    assert.equal((await ask(address, "/lamp")).status, 404);
    const stranger = { "sec-fetch-site": "cross-site" };
    assert.equal((await ask(address, "/kites/red", { headers: stranger })).status, 403);
  });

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
    const climbing = ["..%2fkeys", "%2e%2e%2fkeys", "a/..%2f..%2fkeys", "..%5ckeys"];
    const beginningElsewhere = ["/etc/keys", "%2fetc%2fkeys", "C:/keys", "c%3a%2fkeys", "C:keys"];
    for (const rest of [...climbing, ...beginningElsewhere, "a%00.png", "%zz"]) {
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

  test("HEAD was refused where GET works.", async () => {
    const { news, isLeft } = openNews();
    const { address } = await serve({
      "GET /value": () => ({ width: 12 }),
      "GET /file": () => fileAt(join(import.meta.dirname, "index.ts")),
      "GET /news": () => new Response(news),
    });
    const head = { method: "HEAD" };
    for (const path of ["/value", "/file"]) {
      const [got, told] = [await ask(address, path), await ask(address, path, head)];
      assert.deepEqual([told.status, told.text], [200, ""]);
      assert.equal(told.headers["content-type"], got.headers["content-type"]);
      assert.equal(told.headers["content-length"], got.headers["content-length"]);
    }
    assert.equal((await ask(address, "/news", head)).status, 200);
    assert.equal(isLeft(), true);
    const stranger = { ...head, headers: { "sec-fetch-site": "cross-site" } };
    assert.equal((await ask(address, "/value", stranger)).status, 403);
  });

  test("One bad answer ended the whole program.", async (context) => {
    const { address } = await serve({
      "GET /nothing": () => Promise.reject(),
      "GET /words": () => Promise.reject("a kite"),
      "GET /status": () => {
        throw new Refusal("The map is still drying.", 1_000);
      },
      "GET /response": () => Response.error(),
      "GET /value": () => 1n,
      "GET /good": () => "good",
    });
    const warned = context.mock.method(process, "emitWarning", () => undefined);
    const reasons = {
      "/nothing": /threw something/,
      "/words": /a kite/,
      "/status": /not 1000/,
      "/response": /RangeError/,
      "/value": /BigInt/,
    };
    for (const [at, [path, reason]] of Object.entries(reasons).entries()) {
      const { status, headers } = await ask(address, path);
      assert.deepEqual([status, headers["content-type"]], [500, "text/plain; charset=utf-8"]);
      assert.match(String(warned.mock.calls[at]?.arguments[0]), reason);
    }
    assert.equal((await ask(address, "/good")).status, 200);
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
    const reason = String(warned.mock.calls[0]?.arguments[0]);
    assert.match(reason, /secret-harbor\n.*serve-locally\.test\.ts:\d+/);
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
    assert.equal(headers["cross-origin-opener-policy"], "same-origin");
    assert.equal(headers["cache-control"], "no-store");
    assert.equal((await ask(address, "/own")).headers["content-security-policy"], rules);
  });
});

describe("beginning and end", withNetwork, () => {
  test("Another program at [::1] and the same port was opened instead.", async () => {
    const { address } = await serve({});
    assert.equal(new URL(address).hostname, "127.0.0.1");
  });

  test("Another program at [::1] got the visitors of a page that has a name.", async (context) => {
    const { address } = await serve({ "GET /": () => "ours" }, { name: "kites" });
    const { hostname, port } = new URL(address);
    assert.equal(hostname, "kites.localhost");
    assert.equal((await ask(address, "/")).text, '"ours"');
    const other = createServer().listen(Number(port), "::1");
    const reason = await once(other, "listening").then(
      () => "it listens",
      ({ code }) => code,
    );
    other.close();
    if (reason === "EADDRNOTAVAIL" || reason === "EAFNOSUPPORT") {
      context.skip("This computer has no [::1]");
      return;
    }
    assert.equal(reason, "EADDRINUSE");
  });

  test("A free port was refused, because another program had it at [::1].", async (context) => {
    const other = createServer().listen(0, "::1");
    context.after(() => other.close());
    const isListening = await once(other, "listening").then(
      () => true,
      () => false,
    );
    if (!isListening) {
      context.skip("This computer has no [::1]");
      return;
    }
    const { port } = other.address() as AddressInfo;
    const { listen } = Server.prototype;
    const listenThere = function (this: Server, _: number, host: string) {
      return Reflect.apply(listen, this, [port, host]);
    };
    context.mock.method(Server.prototype, "listen", listenThere as typeof listen, { times: 1 });
    const { address } = await serve({ "GET /": () => "ours" }, { name: "kites" });
    assert.notEqual(new URL(address).port, String(port));
    assert.equal((await ask(address, "/")).text, '"ours"');
  });

  test("A page that was ending at [::1] still answered at 127.0.0.1.", async (context) => {
    const { news } = openNews({ start: (news) => news.enqueue(Buffer.from("data: first\n\n")) });
    const server = await serveLocally({
      port: 0,
      name: "kites",
      answers: {
        "GET /news": () => new Response(news, { headers: { "content-type": "text/event-stream" } }),
        "GET /": () => "ours",
      },
    });
    const { port } = new URL(server.address);
    const open = await fetch(`http://[::1]:${port}/news`).catch(() => undefined);
    const ended = server[Symbol.asyncDispose]();
    if (!open) {
      context.skip("This computer has no [::1]");
      return ended;
    }
    await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
    await open.body?.cancel();
    return ended;
  });

  test("only a word can be the name of a page", async () => {
    for (const name of ["", "Kites", "two words", "a.b", "-kites", "kites/"]) {
      await assert.rejects(serveLocally({ port: 0, name, answers: {} }), RangeError, name);
    }
  });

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
          await setTimeout(50);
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
    const { news: endless, isLeft } = openNews({
      start: (line) => line.enqueue(new TextEncoder().encode("data: first\n\n")),
    });
    const server = await serveLocally({
      port: 0,
      name: "kites",
      answers: {
        "GET /news": () =>
          new Response(endless, { headers: { "content-type": "text/event-stream" } }),
      },
    });
    const news = await fetch(`http://127.0.0.1:${new URL(server.address).port}/news`);
    const reader = news.body?.getReader();
    assert.match(new TextDecoder().decode((await reader?.read())?.value), /first/);
    await server[Symbol.asyncDispose]();
    await assert.rejects(async () => reader?.read());
    assert.equal(isLeft(), true);
  });

  test("The program ended a second later, because a page listened for news.", async () => {
    const isAsked = Promise.withResolvers<void>();
    const server = await serveLocally({
      port: 0,
      answers: {
        "GET /news": () =>
          new Response(openNews().news, {
            headers: { "content-type": "text/event-stream; charset=utf-8" },
          }),
        "POST /finish": async () => {
          isAsked.resolve();
          await setTimeout(50);
          return "kept";
        },
      },
    });
    const { address } = server;
    const listening = ask(address, "/news").catch(() => "ended");
    await setTimeout(50);
    const last = ask(address, "/finish", { method: "POST", headers: ownPage(address) });
    await isAsked.promise;
    const before = performance.now();
    await server[Symbol.asyncDispose]();
    const took = performance.now() - before;
    assert.ok(took < 500, `It took ${took} ms.`);
    assert.equal((await last).text, '"kept"', "what was on its way still arrives");
    assert.equal(await listening, "ended");
  });

  test("Somebody who left early was reported as a fault.", async (context) => {
    const warned = context.mock.method(process, "emitWarning", () => undefined);
    const visits = new EventEmitter();
    const slowly =
      (answer: Answer): Answer =>
      async (asked) => {
        visits.emit("arrived");
        await once(visits, "left");
        return answer(asked);
      };
    const { news, isLeft } = openNews();
    const film = () => fileAt(process.execPath);
    const { address } = await serve({
      "GET /film": film,
      "GET /slow/film": slowly(film),
      "GET /slow/value": slowly(() => ({ width: 12 })),
      "GET /slow/news": slowly(() => new Response(news)),
      "GET /slow/fault": slowly(() => {
        throw new Error("The lamp is broken.");
      }),
    });
    async function visitShortly(path: string): Promise<void> {
      const visit = new AbortController();
      const arrived = once(visits, "arrived");
      const asking = fetch(`${address}${path}`, { signal: visit.signal });
      await Promise.race([asking, arrived]);
      visit.abort();
      await asking.then((answer) => answer.arrayBuffer()).catch(() => undefined);
      await setTimeout(50);
      visits.emit("left");
      await setTimeout(50);
    }
    for (const path of ["film", "slow/film", "slow/value", "slow/news"]) {
      await visitShortly(path);
      assert.equal(warned.mock.callCount(), 0, path);
    }
    assert.equal(isLeft(), true);
    await visitShortly("slow/fault");
    assert.match(String(warned.mock.calls[0]?.arguments[0]), /The lamp is broken/);
  });
});
