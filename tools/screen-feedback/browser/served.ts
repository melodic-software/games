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
const takePicture = pictureFrom(cameraAt(beside("screenshot.js")), {
  wasPassword: watchPasswords(new AbortController().signal),
});

openFeedback({
  session: (around) => ({ ...sessionOverSocket(beside("session"), around), takePicture }),
  adapter: hearAdapter(),
  slices: slicesWithAgent,
  hasAgent: true,
  hasReplies: true,
  hasReceiver: true,
  hasRepository: true,
  marksFrames: true,
  details: ["breadcrumbs", "browser"],
  files: { most: limits.files, mostBytes: limits.fileBytes },
  pictureGaps: word("picture.gaps"),
});
