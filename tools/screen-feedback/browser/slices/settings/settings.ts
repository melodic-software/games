import { make, say } from "@melodic-software/design-system";
import {
  type Row,
  type Value,
  ValueBook,
  type Values,
  valueRow,
} from "@melodic-software/tuning-panel";

import { allRules, readWritten, type SettingName, type Settings } from "#core/settings.ts";

import { quietKey } from "../../keys.ts";
import { partsInside } from "../../parts-inside.ts";
import type { PanelSlice, PanelWindow } from "../../slice.ts";
import { word } from "../../strings.ts";

const subject = "settings";
const styles = new URL("./settings.css", import.meta.url).href;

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

const settingsWith =
  (slices: readonly PanelSlice[]): PanelSlice =>
  (desk) => {
    const { screen, session, settingsInUse, openWindow } = desk;
    screen.wear(styles);
    const inside = partsInside(slices, desk);
    const rules = allRules.filter(([name]) => settingsInUse.includes(name));
    const list = make("div", { class: "settings-list" });
    const help = make("p", { class: "settings-help", role: "status" });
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
      make(
        "div",
        { class: "settings-body" },
        list,
        make("div", { class: "settings-acts" }, ...inside.nodes),
      ),
      make("footer", { class: "settings-foot" }, help, back),
    );
    let shown: Settings | undefined;
    let start = "";
    let rows: readonly Row[] = [];
    let book = new ValueBook([]);
    let isHearing = false;
    const unfolded = new Set<string>();

    function set(name: SettingName, value: unknown): void {
      session.set(name, value).catch(() => {
        say(help, word("settings.failed"));
        draw();
      });
    }
    function change(): void {
      for (const { spot, show } of rows) {
        show();
        const name = spot.id as SettingName;
        const next = book.now(spot);
        if (shown && !isHearing && next !== asOption(shown.now[name])) {
          set(name, readWritten(name, String(next)).value);
        }
      }
    }
    function build(values: Values): void {
      book = new ValueBook([values]);
      book.reset = ({ id }) => set(id as SettingName, undefined);
      book.isDifferent = () => false;
      rows = rules.map(([id]) => valueRow(screen, { book, spot: { subject, id } }));
      const groups = Map.groupBy(rows, ({ spot }) => book.valueOf(spot).group);
      list.replaceChildren(
        ...[...groups].flatMap(([group, ofGroup]) => {
          const nodes = ofGroup.map((row) => row.node);
          return group ? folded(group, nodes) : nodes;
        }),
      );
      for (const { node: row, spot } of rows) {
        const explain = (): void => say(help, book.valueOf(spot).help ?? "");
        row.addEventListener("pointermove", explain);
        row.addEventListener("focusin", explain);
      }
      book.onChange(change);
    }
    function folded(name: string, nodes: readonly HTMLElement[]): HTMLElement[] {
      const inside = make("div", { class: "settings-folded" }, ...nodes);
      const fold = quietKey(
        { words: name, icon: "down", class: "fold settings-fold", help: word("settings.foldHelp") },
        () => {
          unfolded[unfolded.has(name) ? "delete" : "add"](name);
          show();
        },
      );
      function show(): void {
        inside.hidden = !unfolded.has(name);
        fold.ariaExpanded = String(!inside.hidden);
      }
      show();
      return [fold, inside];
    }
    function draw(): void {
      if (!shown || node.hidden) {
        return;
      }
      const { now, without, from } = shown;
      isHearing = true;
      if (start !== JSON.stringify(without)) {
        start = JSON.stringify(without);
        build(valuesOf(shown, rules));
      }
      for (const { spot } of rows) {
        book.set(spot, asOption(now[spot.id as SettingName]));
        book.settle();
      }
      change();
      isHearing = false;
      back.disabled = !Object.values(from).includes("user");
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

export const settings = (slices: readonly PanelSlice[]): PanelSlice =>
  Object.assign(settingsWith(slices), { inside: slices });
