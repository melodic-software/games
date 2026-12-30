import { globSync, statSync } from "node:fs";
import { join } from "node:path";

const home = join(import.meta.dirname, "..");
const isTest = /(?:\.test|journey)\.ts$|\bfixtures\b/;

const files = ["{core,node}/**/*.ts", "browser/{world-in-page,places/hear-place}.ts"];

/**
 * Whether a file that this program holds was saved after it started. It cannot take the new one, and
 * the page shares core/ with it, so a new page would not understand it.
 */
export const programHasChanged = (): boolean =>
  globSync(files, { cwd: home }).some(
    (path) => !isTest.test(path) && statSync(join(home, path)).mtimeMs > performance.timeOrigin,
  );
