import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, connect, createServer } from "node:net";
import { join } from "node:path";
import { Duplex } from "node:stream";
import test, { describe } from "node:test";

import { ask, newFolder, withNetwork } from "./fixtures/ask.ts";
import { askForSocket, openEcho } from "./fixtures/socket.ts";
import { serveLocally } from "./index.ts";

async function openPage(cleanUp: AsyncDisposableStack) {
  const program = await openEcho(cleanUp);
  const answers = { "WEBSOCKET /talk": program.reach, "GET /value": () => 1 };
  const server = await serveLocally({ port: 0, answers });
  return { program, server, address: server.address };
}
const isSocket = (given: Duplex | number | undefined): Duplex =>
  given instanceof Duplex ? given : assert.fail(`There is no socket, but ${given}.`);

const patience = { timeout: 20_000 };

describe("a WebSocket connection", { ...withNetwork, ...patience }, () => {
  test("a page and a program hear each other until one of them leaves", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { program, server, address } = await openPage(cleanUp);
    const serving = cleanUp.use(new AsyncDisposableStack());
    serving.use(server);
    const page = isSocket(await askForSocket(address, "/talk?tab=1"));
    assert.match(
      program.heard[0] ?? "",
      /^GET \/talk\?tab=1 HTTP\/1\.1\r\n.*upgrade: websocket\r\n/is,
    );
    page.write("kite");
    const [echo] = await once(page, "data");
    assert.equal(String(echo), "kite");
    const other = isSocket(await askForSocket(address, "/talk"));
    page.destroy();
    while (program.count() > 1) {
      await new Promise(setImmediate);
    }
    const left = once(other, "close");
    other.resume();
    await serving.disposeAsync();
    await left;
  });

  test("The last words of a program were lost on a slow page.", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const last = Buffer.alloc(20_000_000, "k");
    const program = new Duplex({
      allowHalfOpen: false,
      read() {
        this.push(
          "HTTP/1.1 101 Switching Protocols\r\nupgrade: echo\r\nconnection: upgrade\r\n\r\n",
        );
        this.push(last);
        this.push(null);
      },
      write: (_piece, _encoding, done) => done(),
    });
    const left = once(program, "close");
    const answers = { "WEBSOCKET /talk": () => program };
    const { address } = cleanUp.use(await serveLocally({ port: 0, answers }));
    const page = isSocket(await askForSocket(address, "/talk"));
    await left;
    let heard = 0;
    for await (const piece of page) {
      heard += piece.length;
    }
    assert.equal(heard, last.length);
  });

  test("A program that declined a page still heard its next request.", async () => {
    await using cleanUp = new AsyncDisposableStack();
    let heard = "";
    const program = createServer((socket) => {
      socket.write("HTTP/1.1 426 Upgrade Required\r\ncontent-length: 0\r\n\r\n");
      socket.on("data", (piece) => {
        heard += String(piece);
      });
    }).listen(0, "127.0.0.1");
    cleanUp.defer(() => void program.close());
    await once(program, "listening");
    const { port } = program.address() as AddressInfo;
    const answers = { "WEBSOCKET /talk": () => connect(port, "127.0.0.1") };
    const { address } = cleanUp.use(await serveLocally({ port: 0, answers }));
    const { host, port: own } = new URL(address);
    for (const [kind, status] of [
      ["websocket", 426],
      ["h2c", 404],
    ] as const) {
      const page = connect(Number(own), "127.0.0.1");
      const asked = [`host: ${host}`, `origin: http://${host}`, "connection: upgrade"].join("\r\n");
      page.write(`GET /talk HTTP/1.1\r\n${asked}\r\nupgrade: ${kind}\r\n\r\n`);
      page.write(`GET /secret HTTP/1.1\r\nhost: ${host}\r\n\r\n`);
      page.end();
      const answer = (await page.toArray()).join("");
      assert.match(answer, new RegExp(`^HTTP/1\\.1 ${status} `));
    }
    assert.deepEqual(heard.match(/^GET \S+/gm), ["GET /talk"]);
  });

  test("A page was cut off without a word when its program did not run.", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const answers = { "WEBSOCKET /talk": () => connect(join(newFolder(), "tool.sock")) };
    const { address } = cleanUp.use(await serveLocally({ port: 0, answers }));
    const warned = once(process, "warning");
    assert.equal(await askForSocket(address, "/talk"), 500);
    const [{ message }] = await warned;
    assert.match(message, /ENOENT/);
  });

  test("A page was cut off without a word when its program ended at once.", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const program = createServer((socket) => socket.end("HTTP/1.1")).listen(0, "127.0.0.1");
    cleanUp.defer(() => void program.close());
    await once(program, "listening");
    const { port } = program.address() as AddressInfo;
    const answers = { "WEBSOCKET /talk": () => connect(port, "127.0.0.1") };
    const { address } = cleanUp.use(await serveLocally({ port: 0, answers }));
    const warned = once(process, "warning");
    assert.equal(await askForSocket(address, "/talk"), 500);
    const [{ message }] = await warned;
    assert.match(message, /ended before it answered/);
  });

  test("A server never ended when a page asked for a socket at the last moment.", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const program = await openEcho(cleanUp);
    const { promise: isRead, resolve: read } = Promise.withResolvers<void>();
    const { promise: answer, resolve: giveAnswer } = Promise.withResolvers<number>();
    const answers = {
      "WEBSOCKET /talk": program.reach,
      "GET /slow": () => {
        read();
        return answer;
      },
    };
    const server = await serveLocally({ port: 0, answers });
    const { host, port } = new URL(server.address);
    const page = connect(Number(port), "127.0.0.1");
    cleanUp.defer(() => void page.destroy());
    page.write(`GET /talk HTTP/1.1\r\nhost: ${host}\r\norigin: http://${host}\r\n`);
    const slow = ask(server.address, "/slow");
    await isRead;
    const ended = server[Symbol.asyncDispose]();
    page.write("connection: upgrade\r\nupgrade: websocket\r\n\r\n");
    await once(page, "close");
    giveAnswer(1);
    assert.equal((await slow).status, 200);
    await ended;
    assert.deepEqual(program.heard, []);
  });

  test("A server without sockets refused a request that offered another protocol.", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { address } = cleanUp.use(
      await serveLocally({ port: 0, answers: { "GET /value": () => 1 } }),
    );
    const headers = { connection: "upgrade", upgrade: "h2c" };
    assert.equal((await ask(address, "/value", { headers })).status, 200);
  });

  test("Another page talked to the program.", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { program, server, address } = await openPage(cleanUp);
    cleanUp.use(server);
    for (const stranger of ["http://elsewhere.example", "http://localhost:1", "null"]) {
      assert.equal(await askForSocket(address, "/talk", stranger), 403, stranger);
    }
    assert.deepEqual(program.heard, []);
  });

  test("a page with a name of its own reaches its program, and no other name does", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { reach } = await openEcho(cleanUp);
    const answers = { "WEBSOCKET /talk": reach };
    const { address } = cleanUp.use(await serveLocally({ port: 0, name: "kites", answers }));
    isSocket(await askForSocket(address, "/talk")).destroy();
    assert.equal(await askForSocket(address.replace("kites", "boats"), "/talk"), 403);
  });

  test("an address is either for a socket or to be read", async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { server, address } = await openPage(cleanUp);
    cleanUp.use(server);
    assert.equal(await askForSocket(address, "/value"), 404);
    assert.equal(await askForSocket(address, "/lamp"), 404);
    assert.equal((await ask(address, "/talk")).status, 404);
  });
});
