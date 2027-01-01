import { make, setLatched } from "@melodic-software/design-system";

import { hasMark } from "#core/compose.ts";

import { quietKey } from "../../keys.ts";
import { calloutsOf } from "../../marks-here.ts";
import type { PanelSlice } from "../../slice.ts";
import { seen } from "../../state-icons.ts";
import { word } from "../../strings.ts";

export const marks: PanelSlice<"set"> = ({ session }) => {
  let areShown = true;
  let known: { readonly marked: number; readonly callouts: string } | undefined;
  const set = (next: boolean): void => void session.set("marks", next).catch(() => undefined);
  const node = quietKey(
    {
      words: "",
      icon: seen,
      name: word("marks.show"),
      help: word("marks.showHelp"),
      letter: "M",
      class: "at-end",
    },
    () => set(!areShown),
  );
  node.append(make("span", { class: "tool-words" }, word("marks.title")));
  return {
    node,
    place: "tools",
    show(view) {
      const { comments, settings } = view;
      areShown = settings.now.marks;
      const pointed = calloutsOf(view, undefined);
      const callouts = pointed.map(({ id }) => id).join();
      const marked = [...comments.values()].filter(
        ({ thread, comment }) => !thread && hasMark(comment),
      ).length;
      const isNews = known && (marked > known.marked || (callouts && callouts !== known.callouts));
      if (!areShown && isNews) {
        set(true);
      }
      known = { marked, callouts };
      node.disabled = comments.size + pointed.length === 0;
      setLatched(node, areShown);
    },
  };
};
