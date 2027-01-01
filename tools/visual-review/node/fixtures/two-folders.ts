import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";

const size = { width: 1280, height: 800 };
const drawing = (color: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}"><rect width="100%" height="100%" fill="${color}"/><circle cx="960" cy="200" r="20" fill="white"/></svg>`;

/** A folder with pictures before and after a change. Gone after the test. */
export function makeFolders(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "visual-review-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, color] of Object.entries({
    "before/door.svg": "teal",
    "after/door.svg": "peru",
    "before/garden/gate.svg": "gray",
    "after/garden/gate.svg": "gray",
    "after/light-lamp.svg": "khaki",
    "before/light-lamp.svg": "ivory",
    "after/dark-lamp.svg": "navy",
    "before/dark-lamp.svg": "black",
    "after/window.svg": "skyblue",
  })) {
    const file = join(folder, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, drawing(color));
  }
  return { folder, before: join(folder, "before"), after: join(folder, "after"), size };
}
