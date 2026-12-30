import { globSync, statSync } from "node:fs";
import { join } from "node:path";

const home = join(import.meta.dirname, "..");
const isTest = /(?:\.test|journey)\.ts$|\bfixtures\b/;

/**
 * Whether a file that this program runs was saved after it started. It cannot take the new one, and
 * the page shares core/ with it, so a new page would not understand it.
 */
export const programHasChanged = (): boolean =>
  globSync("{core,node}/**/*.ts", { cwd: home }).some(
    (path) => !isTest.test(path) && statSync(join(home, path)).mtimeMs > performance.timeOrigin,
  );
