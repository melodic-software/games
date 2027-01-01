import { make, openMenu, setLatched } from "@melodic-software/design-system";

import { quietKey } from "./keys.ts";
import type { Desk, PanelPart, Tool, ToolGroup } from "./slice.ts";

type KeyOf<What> = (what: What) => (desk: Desk<"useTool">) => PanelPart;

export const toolKey: KeyOf<Tool> =
  ({ name, icon, title, help, letter }) =>
  ({ session, letFocusGo }) => {
    let isOn = false;
    const key = quietKey({ words: "", icon, name: title, help, letter, class: "tool" }, () => {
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

export interface Grouped extends ToolGroup {
  readonly tools: readonly Tool[];
}
export const toolGroupKey: KeyOf<Grouped> =
  ({ title: name, others: nameOfOthers, tools }) =>
  (desk) => {
    const keys = tools.map((tool) => ({ tool, part: toolKey(tool)(desk) }));
    let chosen = tools[0];
    const others = quietKey({ words: "", icon: "down", name: nameOfOthers, class: "others" }, () =>
      openMenu(
        others,
        name,
        tools.map((tool) => ({
          words: tool.title,
          help: tool.help,
          ...(tool.letter !== undefined && desk.settings().letters && { note: tool.letter }),
          choose() {
            desk.letFocusGo();
            desk.session.useTool(tool.name);
          },
        })),
      ),
    );
    others.ariaHasPopup = "menu";
    return {
      node: make("span", { class: "tool-group" }, ...keys.map(({ part }) => part.node), others),
      place: "tools",
      show(view) {
        chosen = tools.find((tool) => tool.name === view.tool) ?? chosen;
        for (const { tool, part } of keys) {
          part.show(view);
          part.node.hidden = tool !== chosen;
        }
      },
    };
  };
