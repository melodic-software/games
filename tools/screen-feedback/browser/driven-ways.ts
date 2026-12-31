import { limits } from "../core/limits.ts";
import type { Names } from "../core/wire.ts";
import type { Ways } from "./open-feedback.ts";
import { pageWorld } from "./places/page-world.ts";
import { sessionOverDriver } from "./sessions/over-driver.ts";

declare const NAMES: Names;
declare const VERSION: number;

export const drivenWays: Omit<Ways, "slices"> = {
  session: (around) => sessionOverDriver(NAMES, { ...around, version: VERSION }),
  place: pageWorld(NAMES.world),
  isAnswered: true,
  hasRepository: true,
  marksFrames: false,
  settingsOfNoUse: [],
  files: { most: limits.files, mostBytes: limits.fileBytes },
};
