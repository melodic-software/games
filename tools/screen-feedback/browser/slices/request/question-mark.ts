import { cap } from "../../keys.ts";
import { word } from "../../strings.ts";
import type { ViewOfKind } from "./question-view.ts";

export const mark: ViewOfKind<"mark"> = (_question, { point }) => ({
  node: cap(
    { words: word("request.point"), icon: "spot", help: word("request.pointHelp") },
    point,
    "small",
  ),
  more: [],
  hint: word("request.pointAtIt"),
  show: () => undefined,
});
