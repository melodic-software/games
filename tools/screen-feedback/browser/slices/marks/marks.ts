import { make, setLatched } from "@melodic-software/design-system";

import { hasMark } from "#core/compose.ts";

import { asControl } from "../../controls.ts";
import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { seen } from "../../state-icons.ts";
import { word } from "../../strings.ts";

const marksKey: PanelSlice<"set"> = ({ session }) => {
  let areShown = true;
  let known: number | undefined;
  const set = (next: boolean): void => void session.set("marks", next).catch(() => undefined);
  const node = quietKey(
    {
      words: "",
      icon: seen,
      name: word("marks.show"),
      help: word("marks.showHelp"),
      class: "at-end",
    },
    () => set(!areShown),
  );
  node.append(make("span", { class: "tool-words" }, word("marks.title")));
  return {
    node: asControl("marks", node),
    place: "tools",
    show({ comments, settings }) {
      areShown = settings.now.marks;
      const marked = [...comments.values()].filter(
        ({ thread, comment }) => !thread && hasMark(comment),
      ).length;
      if (!areShown && known !== undefined && marked > known) {
        set(true);
      }
      known = marked;
      node.disabled = comments.size === 0;
      setLatched(node, areShown);
    },
  };
};

export const marks: PanelSlice<"set"> = Object.assign(marksKey, {
  settings: ["controls.marks"] as const,
});
