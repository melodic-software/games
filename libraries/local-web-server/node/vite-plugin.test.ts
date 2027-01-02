import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer as createSite } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import test from "node:test";

import { build, createLogger, createServer, type InlineConfig, preview } from "vite";

import { ask, newFolder, ownPage, withNetwork } from "./fixtures/ask.ts";
import { putSmallPage } from "./fixtures/small-page.ts";
import { askForSocket, openEcho } from "./fixtures/socket.ts";
import { forVite, jsonFolder } from "./index.ts";

test("A game in Vite saved what any other page sent.", withNetwork, async (context) => {
  await using cleanUp = new AsyncDisposableStack();
  const program = await openEcho(cleanUp);
  const presets = jsonFolder(join(newFolder(), "presets"));
  const keepsPresets = forVite("keeps-presets", {
    answers: {
      "GET /only-read": () => "read",
      "WEBSOCKET /talk": program.reach,
      "PUT /only-kept": () => "kept",
      "GET /presets/": () => presets.names(),
      "POST /presets/": async ({ rest, sent }) => {
        await presets.write(rest, sent);
        return presets.names();
      },
    },
  });
  const { folder: root } = putSmallPage(newFolder());
  const outDir = newFolder();
  const settings: InlineConfig = {
    configFile: false,
    root,
    logLevel: "silent",
    plugins: [keepsPresets],
    build: {
      outDir,
      emptyOutDir: true,
      rolldownOptions: { input: join(root, "inside/deep.html") },
    },
    optimizeDeps: { noDiscovery: true },
    cacheDir: newFolder(),
    server: { host: "127.0.0.1", port: 0, ws: false, watch: null },
    preview: { host: "127.0.0.1", port: 0 },
  };
  const developing = await createServer(settings);
  context.after(() => developing.close());
  await developing.listen();
  await build(settings);
  const built = await preview(settings);
  context.after(() => built.close());

  for (const { resolvedUrls } of [developing, built]) {
    const address = resolvedUrls?.local[0] ?? "";
    const post = (name: string, headers: Record<string, string>) =>
      ask(address, `/presets/${name}`, {
        method: "POST",
        headers: { host: new URL(address).host, ...headers },
        body: '{"lamp":1}',
      });
    const own = ownPage(address);
    assert.equal((await post("calm", { ...own, origin: "http://localhost:1" })).status, 403);
    assert.equal((await post("calm", { "content-type": "text/plain" })).status, 403);
    assert.equal((await post("..%2Fcalm", own)).status, 404);
    assert.equal((await post("a%2Bb", own)).status, 400);
    assert.equal((await post("Low%20light", own)).text, '["Low light"]');
    assert.equal((await ask(address, "/only-read")).text, '"read"');
    assert.equal(typeof (await askForSocket(address, "/talk")), "object", "a socket");
    assert.equal(await askForSocket(address, "/talk", "http://localhost:1"), 403);
    assert.equal(await askForSocket(address, "/elsewhere"), 404, "no socket is left open");
    const put = { method: "PUT", headers: own, body: "{}" };
    assert.equal((await ask(address, "/only-kept", put)).text, '"kept"');
    const { headers, text } = await ask(address, "/inside/deep.html");
    assert.match(text, /Deeper/, "all else stays with Vite");
    assert.equal(headers["content-security-policy"], undefined);
  }
});

test(
  "in middleware mode sockets reach the server that Vite knows, or Vite says what is missing",
  withNetwork,
  async (context) => {
    await using cleanUp = new AsyncDisposableStack();
    const program = await openEcho(cleanUp);
    const site = createSite();
    const told: string[] = [];
    const open = async (middlewareMode: true | { server: typeof site }) => {
      const vite = await createServer({
        configFile: false,
        root: newFolder(),
        cacheDir: newFolder(),
        customLogger: { ...createLogger("silent"), warn: (words) => told.push(words) },
        plugins: [
          forVite("talks", { answers: { "WEBSOCKET /talk": program.reach } }),
          forVite("answers", { answers: { "WEBSOCKET /answer": program.reach } }),
          forVite("only-reads", { answers: { "GET /only-read": () => "read" } }),
        ],
        optimizeDeps: { noDiscovery: true },
        server: { middlewareMode, ws: false, watch: null },
      });
      context.after(() => vite.close());
      return vite;
    };
    assert.equal(site.listenerCount("upgrade"), 0);
    await open(true);
    assert.equal(told.length, 2);
    assert.match(
      told[0] ?? "",
      /^"talks" cannot open WebSocket connections, .*server: { middlewareMode: { server } }\.$/,
    );
    const vite = await open({ server: site });
    assert.equal(told.length, 2);
    assert.equal(site.listenerCount("upgrade"), 1, "a plugin that only reads takes no sockets");
    await vite.restart();
    assert.equal(site.listenerCount("upgrade"), 1, "a second start takes the place of the first");
    site.on("request", vite.middlewares).listen(0, "127.0.0.1");
    context.after(() => site.close());
    await once(site, "listening");
    const address = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
    const socket = await askForSocket(address, "/talk");
    const other = await askForSocket(address, "/answer");
    assert.ok(typeof socket === "object" && typeof other === "object", "two sockets");
    socket.destroy();
    other.destroy();
    assert.equal(await askForSocket(address, "/elsewhere"), 404, "no socket is left open");
  },
);
