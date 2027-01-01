import { join } from "node:path";

await import("./fixtures/ordinary-browsers.ts");
const [repository = ""] = import.meta.dirname.split("/tools/screen-feedback");
await import(
  join(repository, "tools", "design-options", "node", "consumer-pictures.browser.test.ts")
);

export {};
