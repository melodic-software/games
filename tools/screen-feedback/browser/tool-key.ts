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
      tools: [name],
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
    let chosenByPerson = chosen;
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
    function showChosen(): void {
      for (const { tool, part } of keys) {
        part.node.hidden = tool !== chosen;
      }
    }
    return {
      node: make("span", { class: "tool-group" }, ...keys.map(({ part }) => part.node), others),
      place: "tools",
      tools: tools.map(({ name }) => name),
      prefer(names) {
        const [first] = names.flatMap((name) => tools.find((tool) => tool.name === name) ?? []);
        chosen = first ?? chosenByPerson;
        showChosen();
      },
      show(view) {
        const inUse = tools.find((tool) => tool.name === view.tool);
        if (inUse) {
          chosen = inUse;
          chosenByPerson = inUse;
        }
        for (const { part } of keys) {
          part.show(view);
        }
        showChosen();
      },
    };
  };
