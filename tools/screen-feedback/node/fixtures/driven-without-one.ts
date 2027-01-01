import { drivenWays } from "../../browser/driven-ways.ts";
import { openFeedback } from "../../browser/open-feedback.ts";
import { slicesWithAgent } from "../../browser/slices.ts";

const without = Number(new URLSearchParams(location.search).get("without"));
openFeedback({ ...drivenWays, slices: slicesWithAgent.filter((_, at) => at !== without) });
