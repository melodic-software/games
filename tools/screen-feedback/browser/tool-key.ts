import { make, setLatched } from "@melodic-software/design-system";

import { quietKey } from "./keys.ts";
import type { PanelSlice, Tool } from "./slice.ts";

export const toolKey =
  ({ name, icon, title, help }: Tool): PanelSlice<"useTool"> =>
  ({ session, letFocusGo }) => {
    let isOn = false;
    const key = quietKey({ words: "", icon, name: title, help, class: "tool" }, () => {
      letFocusGo();
      session.useTool(isOn ? undefined : name);
    });
    key.append(make("span", { class: "tool-words" }, title));
    return {
      node: key,
      place: "tools",
      show(view) {
        isOn = view.tool === name;
        setLatched(key, isOn);
      },
    };
  };
