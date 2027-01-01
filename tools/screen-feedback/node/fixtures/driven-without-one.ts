import { drivenWays } from "../../browser/driven-ways.ts";
import { openFeedback } from "../../browser/open-feedback.ts";
import { leftOut } from "./left-out.ts";

const one = leftOut[Number(new URLSearchParams(location.search).get("without"))];
if (one) {
  openFeedback({ ...drivenWays, slices: one.slices });
}
