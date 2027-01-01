import { make, openMenu, setLatched } from "@melodic-software/design-system";

import { asControl, isHidden, isUsable } from "./controls.ts";
import { quietKey } from "./keys.ts";
import type { Desk, PanelPart, Tool, ToolGroup } from "./slice.ts";
import { word } from "./strings.ts";

type KeyOf<What> = (what: What) => (desk: Desk<"useTool">) => PanelPart;

export const toolKey: KeyOf<Tool> =
  ({ name, icon, title, help }) =>
  ({ session, letFocusGo }) => {
    let isOn = false;
    const key = quietKey({ words: "", icon, name: title, help, class: "tool" }, () => {
      letFocusGo();
      session.useTool(isOn ? undefined : name);
    });
    key.append(make("span", { class: "tool-words" }, title));
    return {
      node: asControl(name, key),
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
    let offered: readonly { readonly tool: Tool; readonly isOff: boolean }[] = [];
    const others = quietKey({ words: "", icon: "down", name: nameOfOthers, class: "others" }, () =>
      openMenu(
        others,
        name,
        offered.map(({ tool, isOff }) => ({
          words: tool.title,
          ...(isOff && { note: word("controls.off") }),
          choose() {
            if (isOff) {
              return;
            }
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
        const { now } = view.settings;
        offered = tools
          .filter((tool) => !isHidden(now, tool.name))
          .map((tool) => ({ tool, isOff: !isUsable(now, tool.name) }));
        const usable = offered.filter(({ isOff }) => !isOff).map(({ tool }) => tool);
        const inReach = [
          tools.find((tool) => tool.name === view.tool),
          usable.find((tool) => tool === chosen),
          usable[0],
          offered[0]?.tool,
        ];
        chosen = inReach.find((tool) => tool !== undefined) ?? chosen;
        others.hidden = offered.length < 2;
        for (const { tool, part } of keys) {
          part.show(view);
          part.node.hidden = tool !== chosen;
        }
      },
    };
  };
