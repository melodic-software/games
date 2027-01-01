import { make } from "@melodic-software/design-system";

import { isLook } from "#core/look-rules.ts";
import { allRules, type Settings } from "#core/settings.ts";

import { partsInside } from "../../parts-inside.ts";
import type { PanelSlice, PanelWindow } from "../../slice.ts";
import { word } from "../../strings.ts";
import { valueRows } from "../../value-rows.ts";

const subject = "settings";
const styles = new URL("./settings.css", import.meta.url).href;

const settingsWith =
  (slices: readonly PanelSlice[]): PanelSlice =>
  (desk) => {
    desk.screen.wear(styles);
    const inside = partsInside(slices, desk);
    const rules = allRules.filter(
      ([name]) => desk.settingsInUse.includes(name) && !isLook(name) && name !== "theme",
    );
    const rows = valueRows({
      subject,
      rules,
      desk,
      takeBack: { words: word("settings.reset"), icon: "undo", help: word("settings.resetHelp") },
      takenBack: rules.map(([name]) => name),
      startsOpen: false,
    });
    const node = make(
      "section",
      { class: "settings", "aria-label": word("settings.open") },
      make(
        "div",
        { class: "settings-body", tabindex: -1 },
        ...inside.first,
        rows.list,
        make("div", { class: "settings-acts" }, ...inside.nodes),
      ),
      rows.foot,
    );
    rows.joinIn(node);
    let shown: Settings | undefined;
    const draw = (): void => {
      if (shown && !node.hidden) {
        rows.show(shown);
      }
    };
    const window: PanelWindow = {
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
      show(view) {
        inside.show(view);
        if (view.settings !== shown) {
          shown = view.settings;
          draw();
        }
      },
    };
    return [window, ...inside.others];
  };

export const settings = (slices: readonly PanelSlice[]): PanelSlice =>
  Object.assign(settingsWith(slices), { inside: slices });
