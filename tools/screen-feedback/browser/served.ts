import { limits } from "../core/limits.ts";
import { hearAdapter } from "./adapters/hear-adapter.ts";
import { openFeedback } from "./open-feedback.ts";
import { cameraAt, pictureFrom } from "./picture/load-picture.ts";
import { sessionOverSocket } from "./sessions/over-socket.ts";
import { slicesWithAgent } from "./slices.ts";
import { word } from "./strings.ts";
import { watchPasswords } from "./surface/shown-passwords.ts";

const url = document.currentScript?.getAttribute("src") ?? "";
const beside = (name: string): string => new URL(name, new URL(url, document.baseURI)).href;
const adapter = hearAdapter();
const takePicture = pictureFrom(cameraAt(beside("screenshot.js")), {
  wasPassword: watchPasswords(new AbortController().signal),
  fromPage: adapter.screenshot,
});

openFeedback({
  session: (around) => ({ ...sessionOverSocket(beside("session"), around), takePicture }),
  adapter,
  slices: slicesWithAgent,
  hasReplies: true,
  hasRepository: true,
  marksFrames: true,
  settingsOfNoUse: ["pageErrors", "failedRequests"],
  files: { most: limits.files, mostBytes: limits.fileBytes },
  pictureGaps: word("picture.gaps"),
});
