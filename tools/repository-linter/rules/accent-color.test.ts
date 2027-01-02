import assert from "node:assert/strict";
import test from "node:test";

import { house, listFiles, readText } from "../repository.ts";

test("every slider of the browser takes its color from one rule", () => {
  const styles = listFiles(house).filter((path) => path.endsWith(".css"));
  assert.deepEqual(
    styles.filter((path) => /accent-color\s*:/.test(readText(house, path))),
    ["libraries/design-system/browser/overlay/overlay.css"],
  );
});
