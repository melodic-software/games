import { make, say } from "@melodic-software/design-system";
import {
  type Row,
  rowStop,
  type Value,
  ValueBook,
  type Values,
  valueRow,
} from "@melodic-software/tuning-panel";

import type { Rule } from "#core/look-rules.ts";
import { allRules, type SettingName, type Settings } from "#core/settings.ts";

import { quietKey } from "../../keys.ts";
import type { PanelSlice, Tool } from "../../slice.ts";
import { word } from "../../strings.ts";

const subject = "settings";

function optionsOf(rule: Rule, { themes }: Settings) {
  if ("oneOf" in rule) {
    return {
      options: rule.oneOf.map((one) => one.const),
      optionWords: rule.oneOf.map((one) => one.title),
    };
  }
  const names = themes.map(({ name }) => name);
  return { options: names, optionWords: names };
}

function valuesOf(settings: Settings, rules: typeof allRules): Values {
  const { now, without } = settings;
  const values = rules.map(([name, rule]): [string, Value] => {
    const { title: label, description: help, "x-group": group = "" } = rule;
    const about = { label, help, group };
    if (!("minimum" in rule)) {
      const choice = { ...optionsOf(rule, settings), start: without[name], now: now[name] };
      return [name, { ...about, kind: "choice", ...choice } as Value];
    }
    const { minimum: min, maximum: max, multipleOf: step, "x-unit": unit } = rule;
    const [start, chosen] = [Number(without[name]), Number(now[name])];
    return [name, { ...about, kind: "number", min, max, step, unit, start, now: chosen }];
  });
  return {
    format: "values",
    version: 1,
    subject,
    values: Object.fromEntries(values),
  };
}

export const settings =
  (aboutTool: Tool): PanelSlice<"set" | "useTool"> =>
  ({ screen, session, settingsOfNoUse, openWindow }) => {
    const isColorByHand = (rule: Rule): boolean => "anyOf" in rule;
    const rules = allRules.filter(
      ([name, rule]) => !settingsOfNoUse.includes(name) && !isColorByHand(rule),
    );
    const list = make("div", { class: "settings-list" });
    const help = make("p", { class: "settings-help", role: "status" });
    const back = quietKey(
      { words: word("settings.reset"), icon: "undo", help: word("settings.resetHelp") },
      () => {
        void resetAll();
        openWindow(subject);
      },
    );
    const about = quietKey(
      { words: aboutTool.title, icon: aboutTool.icon, help: aboutTool.help },
      () => {
        openWindow();
        session.useTool(aboutTool.name);
      },
    );
    const node = make(
      "section",
      { class: "settings", "aria-label": word("settings.open") },
      list,
      make("div", {}, about),
      make("footer", { class: "settings-foot" }, help, back),
    );
    let shown: Settings | undefined;
    let start = "";
    let rows: readonly Row[] = [];
    let book = new ValueBook([]);
    let isHearing = false;
    const unfolded = new Set<string>();

    const set = (name: SettingName, value: unknown): Promise<void> =>
      session.set(name, value).catch(() => {
        say(help, word("settings.failed"));
        draw();
      });
    async function resetAll(): Promise<void> {
      const own = allRules.map(([name]) => name).filter((name) => shown?.from[name] === "person");
      const valuesOnTheme = own.filter((name) => name !== "theme");
      await Promise.all(valuesOnTheme.map((name) => set(name, undefined)));
      if (own.includes("theme")) {
        await set("theme", undefined);
      }
    }
    function change(): void {
      for (const { spot, show } of rows) {
        show();
        const name = spot.id as SettingName;
        const next = book.now(spot);
        if (shown && !isHearing && next !== shown.now[name]) {
          void set(name, next);
        }
      }
    }
    function build(values: Values): void {
      book = new ValueBook([values]);
      book.reset = ({ id }) => void set(id as SettingName, undefined);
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
      const { now, without, from, themes } = shown;
      isHearing = true;
      const begins = JSON.stringify([without, themes.map(({ name }) => name)]);
      const held = rows.find((row) => row.node.matches(":focus-within"))?.spot.id;
      const isStale = start !== begins;
      if (isStale) {
        start = begins;
        build(valuesOf(shown, rules));
      }
      for (const { spot } of rows) {
        book.set(spot, now[spot.id as SettingName]);
        book.settle();
      }
      change();
      isHearing = false;
      if (isStale && held) {
        const { node: again } = rows.find(({ spot }) => spot.id === held) ?? {};
        again?.querySelector<HTMLElement>(rowStop)?.focus({ preventScroll: true });
      }
      back.disabled = !Object.values(from).includes("person");
    }
    return {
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
      show({ settings: next }) {
        if (next !== shown) {
          shown = next;
          draw();
        }
      },
    };
  };
