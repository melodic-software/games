import { button } from "../../keys.ts";
import { word } from "../../strings.ts";
import type { ViewOfKind } from "./question-view.ts";

export const mark: ViewOfKind<"mark"> = (_question, { point }) => {
  const key = button(
    { words: word("request.point"), icon: "spot", help: word("request.pointHelp") },
    () => {
      key.blur();
      point();
    },
    "small",
  );
  return { node: key, more: [], hint: word("request.pointAtIt"), show: () => undefined };
};
