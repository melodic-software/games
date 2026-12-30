import { newComment, newId } from "#core/annotation.ts";

import { isAboutPage, type PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { addressHere } from "../../surface/describe.ts";
import { wordsField } from "../../words-field.ts";

/** Say it first and point later, or say something about the whole page. */
export const write: PanelSlice = (desk) => {
  const { drafts } = desk;
  const { box, show } = wordsField(desk, {
    name: word("write.name"),
    hint: word("write.hint"),
    takes: isAboutPage,
    start: () =>
      newComment({
        type: "SpecificResource",
        id: newId(),
        source: addressHere(),
      }),
  });
  box.field.addEventListener("blur", () => {
    const draft = drafts.now();
    if (draft && isAboutPage(draft) && box.isEmpty && !drafts.waitsFor()) {
      void drafts.close();
    }
  });
  return { node: box.node, place: "body", show };
};
