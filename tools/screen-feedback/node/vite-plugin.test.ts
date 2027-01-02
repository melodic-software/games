import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { build, createServer } from "vite";

import { screenFeedbackVitePlugin } from "./vite-plugin.ts";

const page = '<!doctype html><head><script src="/first.js"></script></head><p>Hello</p>';

test("each page of the dev server loads the tool first, and a build holds nothing of it", async () => {
  const root = mkdtempSync(join(tmpdir(), "vite-page-"));
  await using cleanUp = new AsyncDisposableStack();
  cleanUp.defer(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "index.html"), page);
  const settings = {
    root,
    configFile: false as const,
    base: "/app/",
    logLevel: "silent" as const,
    plugins: [screenFeedbackVitePlugin()],
  };

  const server = await createServer({ ...settings, server: { port: 0, host: "127.0.0.1" } });
  cleanUp.defer(() => server.close());
  await server.listen();
  const [address = ""] = server.resolvedUrls?.local ?? [];
  const shown = await (await fetch(address)).text();
  const [first] = /<script[^>]*src="[^"]*"/.exec(shown) ?? [];
  assert.equal(first, '<script src="/screen-feedback/tool.js"');
  const tool = await fetch(new URL("/screen-feedback/tool.js", address));
  assert.equal(tool.headers.get("content-type"), "text/javascript");

  await build(settings);
  const built = readdirSync(join(root, "dist"), { recursive: true, encoding: "utf8" });
  assert.deepEqual(built, ["index.html"]);
  assert.doesNotMatch(readFileSync(join(root, "dist", "index.html"), "utf8"), /feedback/);
});
