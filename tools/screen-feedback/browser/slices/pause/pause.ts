import { setLatched } from "@melodic-software/design-system";

import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

export const pause: PanelSlice<"set"> = ({ session, settings }) => {
  const key = quietKey({ words: "", icon: "still", name: word("pause.motion") }, () => {
    session.set("pause", settings().pause === "on" ? "off" : "on").catch(() => undefined);
  });
  return {
    node: key,
    place: "tools",
    show: (view) => setLatched(key, view.settings.now.pause === "on"),
  };
};
