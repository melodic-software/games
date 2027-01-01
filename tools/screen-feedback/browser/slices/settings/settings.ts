import { make } from "@melodic-software/design-system";

import { isLook } from "#core/look-rules.ts";
import { allRules, type Settings } from "#core/settings.ts";

import { quietKey } from "../../keys.ts";
import type { PanelSlice, PanelWindow, Tool } from "../../slice.ts";
import { word } from "../../strings.ts";
import { valueRows } from "../../value-rows.ts";

const subject = "settings";
type OtherWindow = Pick<PanelWindow, "name" | "icon" | "title" | "help">;

export const settings =
  (aboutTool: Tool, themes: OtherWindow): PanelSlice<"set" | "useTool"> =>
  (desk) => {
    const { session, settingsOfNoUse, openWindow } = desk;
    const rules = allRules.filter(([name]) => !settingsOfNoUse.includes(name) && !isLook(name));
    const inWindow = rules.filter(([name]) => name !== "theme");
    const rows = valueRows({
      subject,
      rules: inWindow,
      desk,
      takeBack: { words: word("settings.reset"), icon: "undo", help: word("settings.resetHelp") },
      takenBack: inWindow.map(([name]) => name),
      startsOpen: false,
    });
    const node = make(
      "section",
      { class: "settings", "aria-label": word("settings.open") },
      quietKey({ words: themes.title, icon: themes.icon, help: themes.help }, () =>
        openWindow(themes.name),
      ),
      rows.list,
      make(
        "div",
        {},
        quietKey({ words: aboutTool.title, icon: aboutTool.icon, help: aboutTool.help }, () => {
          openWindow();
          session.useTool(aboutTool.name);
        }),
      ),
      rows.foot,
    );
    rows.hearKeysIn(node);
    let shown: Settings | undefined;
    const draw = (): void => {
      if (shown && !node.hidden) {
        rows.show(shown);
      }
    };
    return {
      node,
      place: "window",
      name: subject,
      icon: "sliders",
      title: word("settings.open"),
      help: word("settings.open"),
      atFirst: "closed",
      opened() {
        rows.opened();
        draw();
      },
      show({ settings: next }) {
        if (next !== shown) {
          shown = next;
          draw();
        }
      },
    };
  };
