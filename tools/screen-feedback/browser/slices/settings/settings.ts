import { make, say } from "@melodic-software/design-system";
import type { Value, Values } from "@melodic-software/tuning-panel";

import { allRules, readWritten, type SettingName, type Settings } from "#core/settings.ts";

import { quietKey } from "../../keys.ts";
import { partsInside } from "../../parts-inside.ts";
import type { PanelSlice, PanelWindow } from "../../slice.ts";
import { word } from "../../strings.ts";
import { valueList } from "../../value-list.ts";

const subject = "settings";

const asOption = (value: Settings["now"][SettingName]): string | number =>
  typeof value === "boolean" ? String(value) : value;

function valuesOf({ now, without }: Settings, rules: typeof allRules): Values {
  const values = rules.map(([name, rule]): [string, Value] => {
    const { title: label, description: help, "x-group": group = "" } = rule;
    const about = { label, help, group };
    if ("oneOf" in rule) {
      const choice = {
        options: rule.oneOf.map((one) => String(one.const)),
        optionWords: rule.oneOf.map((one) => one.title),
        start: asOption(without[name]),
        now: asOption(now[name]),
      };
      return [name, { ...about, kind: "choice", ...choice } as Value];
    }
    const { minimum: min, maximum: max, multipleOf: step, "x-unit": unit } = rule;
    const [start, chosen] = [Number(without[name]), Number(now[name])];
    return [name, { ...about, kind: "number", min, max, step, unit, start, now: chosen }];
  });
  return { format: "values", version: 1, subject, values: Object.fromEntries(values) };
}

export const settings =
  (slices: readonly PanelSlice[]): PanelSlice =>
  (desk) => {
    const { screen, session, settingsOfNoUse, openWindow } = desk;
    const inside = partsInside(slices, desk);
    const rules = allRules.filter(([name]) => !settingsOfNoUse.includes(name));
    const help = make("p", { class: "settings-help", role: "status" });
    const list = valueList({
      screen,
      explain: help,
      set: (id, to) => set(id as SettingName, readWritten(id, String(to)).value),
      reset: (id) => set(id as SettingName, undefined),
    });
    const back = quietKey(
      { words: word("settings.reset"), icon: "undo", help: word("settings.resetHelp") },
      () => {
        for (const [name] of allRules.filter(([one]) => shown?.from[one] === "user")) {
          set(name, undefined);
        }
        openWindow(subject);
      },
    );
    const node = make(
      "section",
      { class: "settings", "aria-label": word("settings.open") },
      list.node,
      make("div", { class: "settings-acts" }, ...inside.nodes),
      make("footer", { class: "settings-foot" }, help, back),
    );
    let shown: Settings | undefined;

    function set(name: SettingName, value: unknown): void {
      session.set(name, value).catch(() => {
        say(help, word("settings.failed"));
        draw();
      });
    }
    function draw(): void {
      if (!shown || node.hidden) {
        return;
      }
      list.show(valuesOf(shown, rules));
      back.disabled = !Object.values(shown.from).includes("user");
    }
    const window: PanelWindow = {
      node,
      place: "window",
      name: subject,
      icon: "sliders",
      title: word("settings.open"),
      help: word("settings.open"),
      atFirst: "closed",
      opened() {
        say(help, word("settings.help"));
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
