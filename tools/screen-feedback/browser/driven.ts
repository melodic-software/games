import { drivenWays } from "./driven-ways.ts";
import { openFeedback } from "./open-feedback.ts";
import { history } from "./slices/history/history.ts";
import { presence } from "./slices/presence/presence.ts";
import { slicesWith } from "./slices.ts";

openFeedback({ ...drivenWays, slices: slicesWith(presence, history) });
