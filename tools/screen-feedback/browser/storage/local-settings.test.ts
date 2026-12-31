import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { NotSet, openSettings } from "../../core/open-settings.ts";
import { settingsPlaceSuite } from "../../node/conformance/settings-place.ts";
import { localSettings, onSettingsElsewhere } from "./local-settings.ts";

const kept = new Map<string, string>();
const standIn = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, text: string) => void kept.set(key, text),
};
beforeEach(() => {
  kept.clear();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: standIn });
});

settingsPlaceSuite("in this browser", () => () => localSettings({}));

test("what cannot be read is told, holds nothing back, and is not lost to the next theme", () => {
  const foreign = '{ "format": "feedback-theme", "version": 2, "glow": 3 }';
  kept.set("screen-feedback", "{");
  kept.set("screen-feedback-themes", JSON.stringify([foreign]));
  const settings = openSettings(localSettings({ textSize: 120 }));
  assert.equal(settings.now().now.textSize, 120);
  assert.match(settings.mistakes()[0] ?? "", /^"screen-feedback" in this browser: .*JSON/);
  assert.match(
    settings.mistakes()[1] ?? "",
    /-themes" in this browser, number 1: "version" cannot be 2/,
  );
  settings.keepTheme("user", { name: "Neon", values: {} });
  assert.equal(JSON.parse(kept.get("screen-feedback-themes") ?? "")[0], foreign);
  kept.set("screen-feedback-themes", "[1]");
  settings.readAgain();
  assert.match(settings.mistakes().join(), /-themes" in this browser has another form/);
});

test("a browser that refuses its storage leaves the settings of the page", () => {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("Access is denied");
    },
  });
  const settings = openSettings(localSettings({ theme: "Light" }));
  assert.equal(settings.now().now.colorScheme, "light");
  assert.match(settings.mistakes().join(), /Access is denied/);
});

test("what counts for everybody is not changed from a browser", () => {
  const settings = openSettings(localSettings({ theme: "Light" }));
  settings.set("user", "corners", 9);
  assert.throws(() => settings.giveLook(), NotSet);
  assert.deepEqual(
    [...kept.values()].map((text) => JSON.parse(text)),
    [{ corners: 9 }],
  );
});

test("a change of settings or themes in another tab is heard, also when all is cleared", (t) => {
  let listener: ((event: { key: string | null }) => void) | undefined;
  Object.defineProperty(globalThis, "addEventListener", {
    configurable: true,
    value: (_kind: string, hear: typeof listener) => {
      listener = hear;
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, "addEventListener"));
  let heard = 0;
  onSettingsElsewhere(() => {
    heard += 1;
  });
  for (const key of ["screen-feedback", "screen-feedback-themes", null, "of the page"]) {
    listener?.({ key });
  }
  assert.equal(heard, 3);
});
