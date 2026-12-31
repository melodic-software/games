import { limits } from "../core/limits.ts";
import { openFeedback } from "./open-feedback.ts";
import { pictureFrom } from "./picture/load-picture.ts";
import { hearPlace } from "./places/hear-place.ts";
import { sessionOverHttp } from "./sessions/over-http.ts";
import { presence } from "./slices/presence/presence.ts";
import { word } from "./strings.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";

const address = document.currentScript?.getAttribute("src") ?? "";
const beside = (name: string): string => new URL(name, new URL(address, document.baseURI)).href;
const takePicture = pictureFrom(beside("picture.js"), watchPasswords(new AbortController().signal));

openFeedback({
  session: (around) => ({ ...sessionOverHttp(beside("session"), around), takePicture }),
  holdWorld: hearPlace(),
  reader: presence,
  isAnswered: true,
  marksFrames: true,
  settingsOfNoUse: ["pageErrors", "failedRequests"],
  files: { most: limits.files, mostBytes: limits.fileBytes },
  pictureGaps: word("picture.gaps"),
});
