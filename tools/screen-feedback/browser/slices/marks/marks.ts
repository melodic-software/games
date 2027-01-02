import { make, setLatched } from "@melodic-software/design-system";

import { hasMark } from "#core/compose.ts";

import { calloutsHere } from "../../callouts-here.ts";
import { asControl } from "../../controls.ts";
import { quietButton } from "../../keys.ts";
import type { PanelPart, PanelSlice } from "../../slice.ts";
import { seen } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { actionsOnMarks } from "./actions-on-marks.ts";

const marksKey: PanelSlice<"hide"> = ({ drafts, keepSetting, session }) => {
  let areShown = true;
  let known: { readonly marked: number; readonly callouts: string } | undefined;
  const node = quietButton(
    {
      words: "",
      icon: seen,
      name: word("marks.show"),
      help: word("marks.showHelp"),
      letter: "M",
      class: "at-end",
    },
    () => keepSetting("marks", !areShown),
  );
  node.append(make("span", { class: "tool-words" }, word("marks.title")));
  const key: PanelPart = {
    node: asControl("marks", node),
    place: "tools",
    show(view) {
      const { comments, settings } = view;
      areShown = settings.now.marks;
      const pointed = calloutsHere(view);
      const callouts = pointed.map(({ id }) => id).join();
      const marked = [...comments.values()].filter(
        ({ thread, comment }) => !thread && hasMark(comment),
      ).length;
      const isNews = known && (marked > known.marked || (callouts && callouts !== known.callouts));
      if (!areShown && isNews) {
        keepSetting("marks", true);
      }
      known = { marked, callouts };
      node.disabled = comments.size + pointed.length === 0;
      setLatched(node, areShown);
    },
  };
  return [key, ...actionsOnMarks({ drafts, keepSetting, session })];
};

export const marks: PanelSlice<"hide"> = Object.assign(marksKey, {
  settings: ["controls.marks"] as const,
});
