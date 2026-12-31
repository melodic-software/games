import { quietKey, setLatched } from "@melodic-software/design-system";

import type { PanelSlice, Tool } from "./slice.ts";

export const toolKey =
  ({ name, icon, title, help }: Tool): PanelSlice<"useTool"> =>
  ({ session }) => {
    let isOn = false;
    const key = quietKey({ words: title, icon }, () => {
      key.blur();
      session.useTool(isOn ? undefined : name);
    });
    key.title = help;
    return {
      node: key,
      place: "tools",
      show(view) {
        isOn = view.tool === name;
        setLatched(key, isOn);
      },
    };
  };
