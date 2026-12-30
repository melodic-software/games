import { make, quietKey, say, setLatched } from "@melodic-software/design-system";
import {
  type Row,
  type Value,
  ValueBook,
  type Values,
  valueRow,
} from "@melodic-software/tuning-panel";

import { allRules, type SettingName, type Settings } from "#core/settings.ts";

import type { PanelSlice, Tool } from "../../slice.ts";
import { word } from "../../strings.ts";

const subject = "settings";
const toolForTool: Tool["name"] = "aboutTool";

function valuesOf({ now, without }: Settings): Values {
  const values = allRules.map(([name, rule]): [string, Value] => {
    const { title: label, description: help, "x-group": group = "" } = rule;
    const about = { label, help, group };
    if ("oneOf" in rule) {
      const choice = {
        options: rule.oneOf.map((one) => one.const),
        optionWords: rule.oneOf.map((one) => one.title),
        start: without[name],
        now: now[name],
      };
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

/** A key in the head of the panel, and the rows that it opens in the place of everything else. */
export const settings: PanelSlice = ({ screen, session }) => {
  const list = make("div", { class: "settings-list" });
  const help = make("p", { class: "settings-help", role: "status" });
  const back = quietKey({ words: word("settings.reset"), icon: "undo" }, () => {
    for (const [name] of allRules.filter(([one]) => shown?.from[one] === "person")) {
      set(name, undefined);
    }
    // Why: this key is dead now, and the focus would go to the page with it.
    key.focus();
  });
  // Why: from here on everything in the panel takes a mark, so the menu gives way to the rest of it.
  const about = quietKey({ words: word("tool.aboutTool"), icon: "comment" }, () => {
    key.click();
    session.useTool(toolForTool);
  });
  const node = make(
    "section",
    { class: "settings", "aria-label": word("settings.open"), hidden: true },
    list,
    make("div", {}, about),
    make("footer", { class: "settings-foot" }, help, back),
  );
  const key = quietKey({ words: "", icon: "sliders", name: word("settings.open") }, () => {
    node.hidden = !node.hidden;
    setLatched(key, !node.hidden);
    say(help, word("settings.help"));
    draw();
  });
  for (const part of [key, node]) {
    part.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented && !node.hidden) {
        event.stopPropagation();
        key.click();
        key.focus();
      }
    });
  }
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
      if (shown && !isHearing && next !== shown.now[name]) {
        set(name, next);
      }
    }
  }
  function build(values: Values): void {
    book = new ValueBook([values]);
    // Why: who chooses what holds here anyway wants it in every repository. Only this key resets it.
    book.reset = ({ id }) => set(id as SettingName, undefined);
    // Why: a second set to compare with is not offered here, so nothing is to point at it.
    book.isDifferent = () => false;
    rows = allRules.map(([id]) => valueRow(screen, { book, spot: { subject, id } }));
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
    const fold = quietKey({ words: name, icon: "down", class: "settings-fold" }, () => {
      unfolded[unfolded.has(name) ? "delete" : "add"](name);
      show();
    });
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
    // Why: new rows would take the slider out of the hand that moves it.
    if (start !== JSON.stringify(without)) {
      start = JSON.stringify(without);
      build(valuesOf(shown));
    }
    for (const { spot } of rows) {
      book.set(spot, now[spot.id as SettingName]);
      book.settle();
    }
    change();
    isHearing = false;
    back.disabled = !Object.values(from).includes("person");
  }
  return [
    { node: key, place: "tools", show: () => undefined },
    {
      node,
      place: "body",
      show({ settings: next }) {
        if (next !== shown) {
          shown = next;
          draw();
        }
      },
    },
  ];
};
