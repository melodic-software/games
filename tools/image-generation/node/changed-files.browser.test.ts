import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";
import { copyWithTool } from "@melodic-software/local-web-server/working-copy.ts";

import { coloredRound } from "./fixtures/colored-rounds.ts";
import { scratch } from "./fixtures/only-programs.ts";

const cleanUp = new AsyncDisposableStack();
after(() => cleanUp.disposeAsync());
const { inBrowser, openPage } = await onScreen(import.meta.dirname);

async function freePort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return String(port);
}

for (const [command, kept, picture] of [
  ["choose-pictures", "--picks", ".pane img"],
  ["rank-pictures", "--rankings", ".layer:not([inert]) .picture img"],
] as const) {
  test(`An open page of ${command} broke when its files changed.`, inBrowser, async (t) => {
    const round = join(scratch, `${command}.json`);
    writeFileSync(
      round,
      JSON.stringify(coloredRound(`${command}-1`, { ink: "teal", chalk: "peru" })),
    );
    const copy = copyWithTool(cleanUp, "tools/image-generation");
    const words = ["--rounds", round, kept, join(scratch, command), "--by", "test"];
    const page = await copy.start(command, ...words, "--port", await freePort());
    copy.remove("libraries", "tools");
    const tab = await openPage(t, { width: 1280, height: 720, page });
    await tab.locator(picture).first().waitFor();
    assert.equal(await tab.locator(picture).count(), 2);
  });
}
