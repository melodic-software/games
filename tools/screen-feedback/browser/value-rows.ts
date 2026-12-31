import { make, say } from "@melodic-software/design-system";
import {
  type Row,
  type Value,
  ValueBook,
  type Values,
  valueRow,
} from "@melodic-software/tuning-panel";

import type { allRules, SettingName, Settings } from "../core/settings.ts";
import {
  type ColorName,
  colorsOn,
  isColorName,
  type PageSeen,
  tokenOf,
} from "../core/theme-colors.ts";
import { quietKey } from "./keys.ts";
import type { Desk } from "./slice.ts";
import { word } from "./strings.ts";

type Rules = typeof allRules;

function colorShown(name: ColorName, page: PageSeen, { now }: Settings): string {
  const { colors } = colorsOn(page, { ...now, [name]: "auto" });
  return colors[tokenOf(name)] ?? "";
}

function asValue([name, rule]: Rules[number], settings: Settings, page: PageSeen): Value {
  const { title: label, description: help, "x-group": group = "" } = rule;
  const [start, now] = [settings.without[name], settings.now[name]];
  const about = { label, help, group, start, now };
  if ("minimum" in rule) {
    const { minimum: min, maximum: max, multipleOf: step, "x-unit": unit } = rule;
    return { ...about, kind: "number", min, max, step, unit } as Value;
  }
  if (isColorName(name)) {
    const following = colorShown(name, page, settings);
    const shown = (color: unknown): unknown => (color === "auto" ? following : color);
    return { ...about, kind: "color", start: shown(start), now: shown(now) } as Value;
  }
  const all = "oneOf" in rule ? rule.oneOf : [];
  const options = all.map((one) => String(one.const));
  const optionWords = all.map((one) => one.title);
  const texts = { start: String(start), now: String(now) };
  return { ...about, ...texts, kind: "choice", options, optionWords } as Value;
}

interface Given {
  readonly subject: string;
  readonly rules: Rules;
  readonly desk: Pick<Desk<"set">, "screen" | "session" | "explain" | "pageSeen">;
  readonly takeBack: Parameters<typeof quietKey>[0];
  readonly takenBack: readonly SettingName[];
}

export function valueRows({ subject, rules, desk, takeBack, takenBack }: Given) {
  const { screen, session, explain, pageSeen } = desk;
  const list = make("div", { class: "settings-list" });
  const help = make("p", { class: "settings-help", role: "status" });
  const back = quietKey(takeBack, () => void takeAllBack());
  const foot = make("footer", { class: "settings-foot" }, help, back);
  let shown: Settings | undefined;
  let given: Values | undefined;
  let book: ValueBook | undefined;
  let rows: readonly Row[] = [];
  let isHearing = false;

  function optionOf(id: string, next: unknown): unknown {
    const [, rule] = rules.find(([name]) => name === id) ?? [];
    const all = rule && "oneOf" in rule ? rule.oneOf : [];
    return all.find((one) => String(one.const) === next)?.const ?? next;
  }
  const isMine = (name: SettingName): boolean => shown?.from[name] === "user";
  const set = async (name: SettingName, value: unknown): Promise<void> => {
    try {
      await session.set(name, value);
    } catch (error) {
      say(help, explain(error));
      draw();
    }
  };
  async function takeAllBack(): Promise<void> {
    const mine = takenBack.filter(isMine);
    await Promise.all(mine.filter((name) => name !== "theme").map((name) => set(name, undefined)));
    if (mine.includes("theme")) {
      await set("theme", undefined);
    }
  }
  function changed(from: ValueBook): void {
    for (const { spot, show } of rows) {
      show();
      const next = from.now(spot);
      if (!isHearing && next !== given?.values[spot.id]?.now) {
        void set(spot.id as SettingName, optionOf(spot.id, next));
      }
    }
  }
  function build(values: Values): ValueBook {
    const own = new ValueBook([values]);
    own.reset = ({ id }) => void set(id as SettingName, undefined);
    own.isDifferent = () => false;
    rows = rules.map(([id]) => valueRow(screen, { book: own, spot: { subject, id } }));
    const groups = Map.groupBy(rows, ({ spot }) => own.valueOf(spot).group);
    list.replaceChildren(
      ...[...groups].flatMap(([group, ofGroup]) => {
        const nodes = ofGroup.map((row) => row.node);
        return group ? folded(group, nodes) : nodes;
      }),
    );
    for (const { node, spot } of rows) {
      const tell = (): void => say(help, own.valueOf(spot).help ?? "");
      node.addEventListener("pointermove", tell);
      node.addEventListener("focusin", tell);
    }
    own.onChange(() => changed(own));
    return own;
  }
  function draw(): void {
    if (!shown) {
      return;
    }
    const settings = shown;
    const values = rules.map((rule) => [rule[0], asValue(rule, settings, pageSeen())]);
    given = { format: "values", version: 1, subject, values: Object.fromEntries(values) };
    isHearing = true;
    book ??= build(given);
    book.follow(given);
    isHearing = false;
    back.disabled = !takenBack.some(isMine);
  }
  return {
    list,
    foot,
    say: (words: string): void => say(help, words),
    show(settings: Settings): void {
      shown = settings;
      draw();
    },
  };
}

function folded(name: string, nodes: readonly HTMLElement[]): HTMLElement[] {
  const inside = make("div", { class: "settings-folded", hidden: true }, ...nodes);
  const fold = quietKey(
    { words: name, icon: "down", class: "fold settings-fold", help: word("settings.foldHelp") },
    () => {
      inside.hidden = !inside.hidden;
      fold.ariaExpanded = String(!inside.hidden);
    },
  );
  fold.ariaExpanded = "false";
  return [fold, inside];
}
