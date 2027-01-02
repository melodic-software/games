import { join } from "node:path";

await import("./fixtures/ordinary-browsers.ts");
const [repository = ""] = import.meta.dirname.split("/tools/screen-feedback");
for (const file of [
  "libraries/design-system/browser/controls/controls.browser.test.ts",
  "libraries/tuning-panel/browser/ink.browser.test.ts",
  "tools/design-options/browser/ink.browser.test.ts",
  "tools/image-generation/browser/ink.browser.test.ts",
  "libraries/image-comparison/browser/image-comparison.browser.test.ts",
  "libraries/message-composer/browser/message-composer.browser.test.ts",
]) {
  await import(join(repository, file));
}
