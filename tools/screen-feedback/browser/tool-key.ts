import { quietKey, setLatched } from "@melodic-software/design-system";

import type { PanelSlice, Tool } from "./slice.ts";
import { word } from "./strings.ts";

/** The key in the panel that begins and ends a tool. */
export const toolKey =
  ({ name, icon }: Tool): PanelSlice =>
  ({ session }) => {
    let isOn = false;
    const key = quietKey({ words: word(`tool.${name}`), icon }, () => {
      // Why: from here on the arrows move the mark, so they must not stay with the key.
      key.blur();
      session.useTool(isOn ? undefined : name);
    });
    return {
      node: key,
      place: "tools",
      show(view) {
        isOn = view.tool === name;
        setLatched(key, isOn);
      },
    };
  };
