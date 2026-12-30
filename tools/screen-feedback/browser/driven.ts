import type { Names } from "../core/wire.ts";
import { openFeedback } from "./open-feedback.ts";
import { pageWorld } from "./places/page-world.ts";
import { sessionOverDriver } from "./sessions/over-driver.ts";
import { presence } from "./slices/presence/presence.ts";

declare const NAMES: Names;

openFeedback({
  session: (around) => sessionOverDriver(NAMES, around),
  holdWorld: pageWorld(NAMES.world),
  reader: presence,
  isAnswered: true,
  marksFrames: false,
});
