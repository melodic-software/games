import { make } from "@melodic-software/design-system";

import { newComment, newIdAlsoOnPlainHttp } from "#core/annotation.ts";

import { detailsList } from "../../desk/details-list.ts";
import { isAboutPage, type PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { addressHere } from "../../surface/describe.ts";
import { wordsField } from "../../words-field.ts";

export const write: PanelSlice<"useTool"> = (desk) => {
  const { drafts } = desk;
  const { box, show, send } = wordsField(desk, {
    name: word("write.name"),
    hint: word("write.hint"),
    takes: isAboutPage,
    start: () =>
      newComment({
        type: "SpecificResource",
        id: newIdAlsoOnPlainHttp(),
        source: addressHere(),
      }),
  });
  box.field.addEventListener("blur", () => {
    const draft = drafts.now();
    if (draft && isAboutPage(draft) && box.isEmpty && !drafts.waitsFor()) {
      void drafts.close();
    }
  });
  const details = detailsList(drafts, { takes: isAboutPage, send });
  const extras = make("div", { class: "extras" }, details.key);
  return [
    { node: box.node, place: "body", show },
    { node: extras, place: "body", show: details.show },
    { node: details.node, place: "body", show: () => undefined },
  ];
};
