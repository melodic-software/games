import { openFeedback } from "./open-feedback.ts";
import { hearPlace } from "./places/hear-place.ts";
import { sessionOverHttp } from "./sessions/over-http.ts";
import { presence } from "./slices/presence/presence.ts";

const address = document.currentScript?.getAttribute("src") ?? "";
const session = new URL("session", new URL(address, document.baseURI)).href;

openFeedback({
  session: (around) => sessionOverHttp(session, around),
  holdWorld: hearPlace(),
  reader: presence,
  isAnswered: true,
  marksFrames: true,
});
