import { setLatched } from "@melodic-software/design-system";

import { quietKey } from "./keys.ts";
import type { PanelSlice, Tool } from "./slice.ts";

export const toolKey =
  ({ name, icon, title, help }: Tool): PanelSlice<"useTool"> =>
  ({ session }) => {
    let isOn = false;
    const key = quietKey({ words: title, icon, help }, () => {
      key.blur();
      session.useTool(isOn ? undefined : name);
    });
    key.dataset.tool = name;
    return {
      node: key,
      place: "tools",
      show(view) {
        isOn = view.tool === name;
        setLatched(key, isOn);
      },
    };
  };
