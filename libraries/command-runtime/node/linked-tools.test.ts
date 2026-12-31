import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";

import { openToolbox } from "./tools.ts";

const scratch = mkdtempSync(join(tmpdir(), "linked-tools-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

function put(path: string, content: string | object): void {
  const file = join(scratch, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
}

test("a linked tool takes cards and adapters from the packages of its own repository", async () => {
  const packages = "home/node_modules/@orchard";
  const card = {
    summary: "Say how",
    input: { type: "object", properties: {} },
    writes: "settings/1",
  };
  put(`${packages}/cards/package.json`, {
    name: "@orchard/cards",
    exports: { "./say.tool.json": "./say.json" },
  });
  put(`${packages}/cards/say.json`, card);
  put(`${packages}/ways/package.json`, {
    name: "@orchard/ways",
    type: "module",
    exports: { "./ways/up.ts": "./up.ts" },
  });
  put(`${packages}/ways/up.ts`, 'export const name = "up";\n');
  const tools = "home/experiments/orchard";
  const how = { description: "How it is done.", adapters: "@orchard/ways/ways", default: "up" };
  put(`${tools}/extends.tool.json`, {
    extends: "@orchard/cards/say.tool.json",
    summary: "Say it another way",
  });
  put(`${tools}/adapts.tool.json`, { ...card, settings: { how } });
  mkdirSync(join(scratch, "guest/experiments"), { recursive: true });
  symlinkSync(join(scratch, tools), join(scratch, "guest/experiments/orchard"), "junction");

  const toolbox = await openToolbox(join(scratch, "guest"));
  assert.deepEqual(toolbox.problems, []);
  assert.deepEqual([...toolbox.tools.keys()], ["adapts", "extends"]);
});
