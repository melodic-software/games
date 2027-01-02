import { drivenWays } from "../../browser/driven-ways.ts";
import { openFeedback } from "../../browser/open-feedback.ts";
import { slicesWithAgent } from "../../browser/slices.ts";
import { sampleTool } from "./sample-tool.ts";
import { sampleWindow } from "./sample-window.ts";

openFeedback({ ...drivenWays, slices: [...slicesWithAgent, sampleWindow, sampleTool] });
