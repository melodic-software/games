import { namesOfRecorded } from "../core/details.ts";
import { limits } from "../core/limits.ts";
import type { Names } from "../core/wire.ts";
import { pageWorld } from "./adapters/page-world.ts";
import type { Ways } from "./open-feedback.ts";
import { sessionOverDriver } from "./sessions/over-driver.ts";

declare const NAMES: Names;
declare const VERSION: number;

export const drivenWays: Omit<Ways, "slices"> = {
  session: (around) => sessionOverDriver(NAMES, { ...around, version: VERSION }),
  adapter: pageWorld(NAMES.world),
  hasAgent: true,
  hasReplies: true,
  hasReceiver: true,
  hasRepository: true,
  marksFrames: false,
  details: namesOfRecorded,
  files: { most: limits.files, mostBytes: limits.fileBytes },
};
