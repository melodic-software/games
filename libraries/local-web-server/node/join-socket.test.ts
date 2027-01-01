import assert from "node:assert/strict";
import { once } from "node:events";
import { Duplex } from "node:stream";
import test, { describe } from "node:test";

import { ask, withNetwork } from "./fixtures/ask.ts";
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

describe("a WebSocket connection", withNetwork, () => {
  test("a page and a program hear each other until one of them leaves", patience, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { program, server, address } = await openPage(cleanUp);
    const serving = cleanUp.use(new AsyncDisposableStack());
    serving.use(server);
    const page = isSocket(await askForSocket(address, "/talk?tab=1"));
    assert.match(program.heard[0] ?? "", /^GET \/talk\?tab=1 HTTP\/1\.1\r\n.*upgrade: echo\r\n/is);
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

  test("The last words of a program were lost on a slow page.", patience, async () => {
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
