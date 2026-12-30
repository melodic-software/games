import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { scratch } from "../fixtures/only-programs.ts";
import { drawingOf, photographing } from "../fixtures/pretend-claude.ts";
import type { Maker } from "./provider.ts";
import { askMaker } from "./request-image.ts";

test("A new picture replaced one that was already there.", async () => {
  const place = join(mkdtempSync(join(scratch, "taken-")), "front");
  writeFileSync(`${place}.svg`, "the picture of before");
  const maker: Maker = {
    name: "pretend",
    looksAt: 0,
    make({ workFolder }) {
      const file = join(workFolder, "new.svg");
      writeFileSync(file, drawingOf("new"));
      return Promise.resolve({ file, origin: "a test", terms: "none" });
    },
  };
  const ask = {
    maker,
    words: "A paper lantern",
    shape: "3:2",
    references: [],
    settings: { models: {}, weekMustStay: 0, forget: false, looks: 1 },
    patience: 60,
    claimPlace: () => Promise.resolve(place),
  };
  await assert.rejects(askMaker(ask, photographing), { code: "EEXIST" });
  assert.equal(readFileSync(`${place}.svg`, "utf8"), "the picture of before");
});
