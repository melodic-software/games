import { limits } from "../core/limits.ts";
import type { Names } from "../core/wire.ts";
import { openFeedback } from "./open-feedback.ts";
import { pageWorld } from "./places/page-world.ts";
import { sessionOverDriver } from "./sessions/over-driver.ts";
import { presence } from "./slices/presence/presence.ts";

declare const NAMES: Names;
declare const VERSION: number;

openFeedback({
  session: (around) => sessionOverDriver(NAMES, { ...around, version: VERSION }),
  holdWorld: pageWorld(NAMES.world),
  reader: presence,
  isAnswered: true,
  marksFrames: false,
  settingsOfNoUse: [],
  files: { most: limits.files, mostBytes: limits.fileBytes },
});
