import { limits } from "../core/limits.ts";
import { openFeedback } from "./open-feedback.ts";
import { cameraAt, pictureFrom } from "./picture/load-picture.ts";
import { hearPlace } from "./places/hear-place.ts";
import { sessionOverHttp } from "./sessions/over-http.ts";
import { slicesWithAgent } from "./slices.ts";
import { word } from "./strings.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";

const address = document.currentScript?.getAttribute("src") ?? "";
const beside = (name: string): string => new URL(name, new URL(address, document.baseURI)).href;
const place = hearPlace();
const takePicture = pictureFrom(cameraAt(beside("picture.js")), {
  wasPassword: watchPasswords(new AbortController().signal),
  ofPlace: place.picture,
});

openFeedback({
  session: (around) => ({ ...sessionOverHttp(beside("session"), around), takePicture }),
  place,
  slices: slicesWithAgent,
  isAnswered: true,
  hasRepository: true,
  marksFrames: true,
  settingsOfNoUse: ["pageErrors", "failedRequests"],
  files: { most: limits.files, mostBytes: limits.fileBytes },
  pictureGaps: word("picture.gaps"),
});
