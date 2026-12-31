import { drivenWays } from "../../browser/driven-ways.ts";
import { openFeedback } from "../../browser/open-feedback.ts";
import { history } from "../../browser/slices/history/history.ts";
import { presence } from "../../browser/slices/presence/presence.ts";
import { slicesWith } from "../../browser/slices.ts";
import { sampleTool } from "./sample-tool.ts";
import { sampleWindow } from "./sample-window.ts";

openFeedback({
  ...drivenWays,
  slices: [...slicesWith(presence, history), sampleWindow, sampleTool],
});
