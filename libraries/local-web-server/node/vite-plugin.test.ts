import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";

import { build, createServer, type InlineConfig, preview } from "vite";

import { ask, newFolder, ownPage, withNetwork } from "./fixtures/ask.ts";
import { putSmallPage } from "./fixtures/small-page.ts";
import { askForSocket, openEcho } from "./fixtures/socket.ts";
import { forVite, jsonFolder } from "./index.ts";

test("A game in Vite saved what any other page sent.", withNetwork, async (context) => {
  await using cleanUp = new AsyncDisposableStack();
  const program = await openEcho(cleanUp);
  const sets = jsonFolder(join(newFolder(), "sets"));
  const keepsSets = forVite("keeps-sets", {
    answers: {
      "GET /only-read": () => "read",
      "GET /talk": program.reach,
      "PUT /only-kept": () => "kept",
      "GET /sets/": () => sets.names(),
      "POST /sets/": async ({ rest, sent }) => {
        await sets.write(rest, sent);
        return sets.names();
      },
    },
  });
  const { folder: root } = putSmallPage(newFolder());
  const outDir = newFolder();
  const settings: InlineConfig = {
    configFile: false,
    root,
    logLevel: "silent",
    plugins: [keepsSets],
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
      ask(address, `/sets/${name}`, {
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
    const put = { method: "PUT", headers: own, body: "{}" };
    assert.equal((await ask(address, "/only-kept", put)).text, '"kept"');
    const { headers, text } = await ask(address, "/inside/deep.html");
    assert.match(text, /Deeper/, "all else stays with Vite");
    assert.equal(headers["content-security-policy"], undefined);
  }
});
