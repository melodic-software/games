import { quietKey, setLatched } from "@melodic-software/design-system";

import type { PanelSlice, Tool } from "./slice.ts";
import { word } from "./strings.ts";

export const toolKey =
  ({ name, icon }: Tool): PanelSlice =>
  ({ session }) => {
    let isOn = false;
    const key = quietKey({ words: word(`tool.${name}`), icon }, () => {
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
