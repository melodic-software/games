import { make } from "@melodic-software/design-system";

import { word } from "../../strings.ts";
import { ownWords } from "./own-words.ts";
import type { ViewOfKind } from "./question-view.ts";

export const text: ViewOfKind<"text"> = ({ question, suggestion }, { say, goOn }) => {
  const { field, show } = ownWords({
    name: question,
    hint: word("request.ownWords"),
    write: (written) => say({ text: written }),
    goOn,
  });
  const about = suggestion && word("request.suggestedAnswer", { ...suggestion });
  return {
    node: field,
    more: about ? [make("p", { class: "suggested" }, about)] : [],
    field,
    hint: word("request.writeWords"),
    show: ({ text: written = "" }) => show(written),
  };
};
