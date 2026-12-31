import { make } from "@melodic-software/design-system";

import { word } from "../../strings.ts";
import type { ViewOfKind } from "./ask-view.ts";
import { ownWords } from "./own-words.ts";

export const words: ViewOfKind<"words"> = ({ question, suggest }, { say, goOn }) => {
  const { field, show } = ownWords({
    name: question,
    hint: word("request.ownWords"),
    write: (written) => say({ words: written }),
    goOn,
  });
  const about = suggest && word("request.suggestedAnswer", { ...suggest });
  return {
    node: field,
    more: about ? [make("p", { class: "suggested" }, about)] : [],
    field,
    hint: word("request.writeWords"),
    show: ({ words: written = "" }) => show(written),
  };
};
