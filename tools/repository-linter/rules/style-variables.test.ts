import assert from "node:assert/strict";
import test from "node:test";

import { house, listFiles } from "../repository.ts";
import { Selection } from "../selection.ts";
import { readSettings } from "../settings.ts";
import { undeclaredVariables } from "../style-variables.ts";
import { addTool, put, tryRules } from "../try-rules.ts";
import { checkStyleVariables, readStyles } from "./style-variables.ts";

const look = "libraries/design-system/browser";
const { accepts, refuses } = tryRules((root) => {
  addTool(root, "design-system");
  addTool(root, "clock");
  put(root, `${look}/theme/colors.json`, { paint: "#123456" });
  put(root, `${look}/theme/tokens.css`, ":root { --space: 1em; }\n");
}, checkStyleVariables);
const page = "libraries/clock/browser/page.css";

refuses(
  "a style variable that nothing declares",
  /page\.css:2 uses --pain, which neither its package nor libraries\/design-system declares/,
  (root) => put(root, page, "p {\n  color: var(--pain);\n}\n"),
);
refuses("a name that only a test declares", /page\.css:1 uses --wide/, (root) => {
  put(root, page, "p { width: var(--wide); }\n");
  put(root, "libraries/clock/browser/page.test.ts", 'style.setProperty("--wide", "1px");\n');
});
accepts("colors and sizes of the design system, and any name in a test", (root) => {
  put(root, page, "p { color: var(--paint); margin: var(--space); }\n");
  put(root, "libraries/clock/browser/fixtures/page.css", "p { color: var(--pain); }\n");
});

test("without one color, every use of it is reported", () => {
  const { sources, known } = readStyles({
    root: house,
    files: listFiles(house),
    selection: Selection.everything,
    settings: readSettings(house),
  });
  assert.deepEqual(undeclaredVariables(sources, known), []);
  const color = "on-paint";
  const uses = sources.flatMap(({ path, text }) =>
    text.split("\n").flatMap((line, index) =>
      line
        .split(`var(--${color})`)
        .slice(1)
        .map(() => `${path}:${index + 1}: --${color}`),
    ),
  );
  assert.ok(uses.length > 10);
  const colors = known.colors.filter((name) => name !== color);
  assert.deepEqual(undeclaredVariables(sources, { ...known, colors }), uses);
});
