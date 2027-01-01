import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { WebSocket } from "ws";

import type { FileToKeep, PersonSession } from "../core/contracts.ts";
import { ordinaryTabs } from "./ordinary-tabs.ts";

const pieceBytes = 1_000_000;
const pieces = 20;

test("a file waits in the page until the disk has taken what came before", async () => {
  await using cleanUp = new AsyncDisposableStack();
  const goOn = Promise.withResolvers<void>();
  let bytesKept = 0;
  const person: Partial<PersonSession> = {
    open: () => undefined,
    async keepFile({ content }: FileToKeep) {
      await goOn.promise;
      for await (const piece of content) {
        bytesKept += piece.length;
      }
    },
  };
  const tabs = ordinaryTabs({ openTab: () => person as PersonSession, changed: () => undefined });
  const server = createServer().on("upgrade", tabs.join);
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  cleanUp.defer(() => void server.close());
  cleanUp.defer(() => tabs.close());
  const { port } = server.address() as AddressInfo;
  const page = new WebSocket(`ws://127.0.0.1:${port}/?tab=one`);
  await new Promise((resolve) => void page.once("open", resolve));

  let taken = 0;
  const allTaken = Promise.withResolvers<void>();
  const content = Buffer.alloc(pieceBytes).toString("base64");
  const sendNext = (): void => {
    const piece = { type: "file-piece", id: "1", name: "large.bin", content, request: "1" };
    page.send(JSON.stringify({ ...piece, from: taken * pieceBytes, bytes: pieces * pieceBytes }));
  };
  page.on("message", (text) => {
    assert.equal(JSON.parse(String(text)).outcome.isDone, true);
    taken += 1;
    if (taken < pieces) {
      sendNext();
    } else {
      allTaken.resolve();
    }
  });
  sendNext();
  await setTimeout(500);
  assert.ok(taken < 3, `${taken} pieces wait in the memory of the program`);
  goOn.resolve();
  await allTaken.promise;
  assert.equal(bytesKept, pieces * pieceBytes);
});
