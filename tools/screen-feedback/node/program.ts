import { globSync, statSync } from "node:fs";
import { join } from "node:path";

const home = join(import.meta.dirname, "..");
const isTest = /(?:\.test|journey)\.ts$|\bfixtures\b/;

const files = ["{core,node}/**/*.ts", "browser/{world-in-page,adapters/hear-adapter}.ts"];

export const programHasChanged = (): boolean =>
  globSync(files, { cwd: home }).some(
    (path) => !isTest.test(path) && statSync(join(home, path)).mtimeMs > performance.timeOrigin,
  );
