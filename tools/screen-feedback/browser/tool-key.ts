import { make, openMenu, setLatched } from "@melodic-software/design-system";

import { asControl, isHidden, isUsable } from "./controls.ts";
import { quietButton } from "./keys.ts";
import type { Desk, PanelPart, Tool, ToolGroup, View } from "./slice.ts";
import { word } from "./strings.ts";

type KeyOf<What> = (what: What) => (desk: Desk<"useTool">) => PanelPart;

export const toolKey: KeyOf<Tool> =
  ({ name, icon, title, help, letter }) =>
  ({ session, letFocusGo }) => {
    let isOn = false;
    const key = quietButton({ words: "", icon, name: title, help, letter, class: "tool" }, () => {
      letFocusGo();
      session.useTool(isOn ? undefined : name);
    });
    key.append(make("span", { class: "tool-words" }, title));
    return {
      node: asControl(name, key),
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
    let offered: readonly { readonly tool: Tool; readonly isOff: boolean }[] = [];
    const others = quietButton(
      { words: "", icon: "down", name: nameOfOthers, class: "others" },
      () =>
        openMenu(
          others,
          name,
          offered.map(({ tool, isOff }) => ({
            words: tool.title,
            help: tool.help,
            ...noteOf(tool, isOff),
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
    function noteOf({ letter }: Tool, isOff: boolean): { readonly note?: string } {
      if (isOff) {
        return { note: word("controls.off") };
      }
      return letter !== undefined && desk.settings().singleKeyShortcuts ? { note: letter } : {};
    }
    function showChosen(): void {
      for (const { tool, part } of keys) {
        part.node.hidden = tool !== chosen;
      }
    }
    function offer({ settings: { now } }: View): void {
      offered = tools
        .filter(({ name }) => !isHidden(now, name))
        .map((tool) => ({ tool, isOff: !isUsable(now, tool.name) }));
      if (!offered.some(({ tool, isOff }) => tool === chosen && !isOff)) {
        const first = offered.find(({ isOff }) => !isOff) ?? offered[0];
        chosen = first?.tool ?? chosen;
      }
      others.hidden = offered.length < 2;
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
        offer(view);
        showChosen();
      },
    };
  };
