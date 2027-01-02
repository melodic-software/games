import { type KeyAction, listenWithin, make, say } from "@melodic-software/design-system";
import { type Preset, valueEditor } from "@melodic-software/tuning-panel";
import type { Value, Values } from "@melodic-software/tuning-values/value.ts";

import type { LookValues, Theme } from "../core/built-in.ts";
import type { allRules, SettingName, Settings } from "../core/settings.ts";
import {
  type ColorName,
  colorsOn,
  isColorName,
  type PageSeen,
  tokenOf,
} from "../core/theme-colors.ts";
import { optionCalled } from "../core/written-value.ts";
import { quietButton } from "./keys.ts";
import { whyNotSaved } from "./refused-words.ts";
import type { Desk } from "./slice.ts";
import { word } from "./strings.ts";

type Rules = typeof allRules;
type Given = Readonly<Partial<Record<SettingName, unknown>>>;

function asValue([name, rule]: Rules[number], start: unknown, now: unknown): Value {
  const { title: label, description: help, "x-group": group = "" } = rule;
  const about = { label, help, group, start, now };
  if ("minimum" in rule) {
    const { minimum: min, maximum: max, multipleOf: step, "x-unit": unit } = rule;
    return { ...about, kind: "number", min, max, step, unit } as Value;
  }
  if (isColorName(name)) {
    return { ...about, kind: "color" } as Value;
  }
  const all = "oneOf" in rule ? rule.oneOf : [];
  const options = all.map((one) => String(one.const));
  const optionWords = all.map((one) => one.title);
  const texts = { start: String(start), now: String(now) };
  return { ...about, ...texts, kind: "choice", options, optionWords } as Value;
}
function listOf(
  subject: string,
  rules: Rules,
  { start, now }: { start: Given; now: Given },
): Values {
  const values = rules.map((one) => {
    const [name, { default: fallback }] = one;
    const begin = start[name] ?? fallback;
    return [name, asValue(one, begin, now[name] ?? begin)];
  });
  return { format: "values", version: 1, subject, values: Object.fromEntries(values) };
}
const settingsIn = ({ values }: Values): Given =>
  Object.fromEntries(Object.entries(values).map(([name, { now }]) => [name, now]));
function colorFollowed(name: ColorName, page: PageSeen, { now }: Settings): string {
  const { colors } = colorsOn(page, { ...now, [name]: "auto" });
  return colors[tokenOf(name)] ?? "";
}

interface Presets {
  readonly all: () => readonly Theme[];
  readonly wear: (theme: Theme) => Promise<unknown>;
  readonly tryOn: (theme: Theme | undefined) => void;
}
interface About {
  readonly subject: string;
  readonly rules: Rules;
  readonly desk: Pick<Desk<"set">, "screen" | "session" | "pageSeen" | "tellTrouble">;
  readonly takeBack: Parameters<typeof quietButton>[0];
  readonly takenBack: readonly SettingName[];
  readonly startsOpen: boolean;
  readonly presets?: Presets;
}

export function valueRows(about: About) {
  const { subject, rules, desk, takeBack, takenBack, startsOpen, presets } = about;
  const { screen, session, pageSeen } = desk;
  screen.wear(new URL("./value-rows.css", import.meta.url).href);
  let shown: Settings | undefined;
  let given = listOf(subject, rules, { start: {}, now: {} });
  let handedOver = settingsIn(given);
  let waitsFor = 0;
  let isBehind = false;
  let worn: string | undefined;
  let isHearing = false;

  const editor = valueEditor(screen, {
    lists: [given],
    changed,
    wish: showRows,
    startsOpen: () => startsOpen,
    advice: word("settings.help"),
    ...(presets && { store: { list: async () => presets.all().map(asPreset) }, peeked: tryOn }),
  });
  const { book } = editor.state;
  const back = quietButton(takeBack, () => void takeAllBack());
  const trouble = make("p", { class: "trouble", role: "alert" });
  const list = make(
    "div",
    { class: "settings-list" },
    presets && editor.find.node,
    editor.list.node,
  );
  const foot = make(
    "footer",
    { class: "settings-foot" },
    presets && editor.tray.node,
    trouble,
    editor.help,
    presets && editor.compare,
    back,
  );

  const asPreset = ({ name, values }: Theme): Preset => ({
    name,
    values: listOf(subject, rules, { start: {}, now: values }),
  });
  function lookIn({ values }: Values): LookValues {
    const own = rules.flatMap(([name, rule]) => {
      const now = values[name]?.now;
      const setting = optionCalled(String(now), rule) ?? now;
      return setting === rule.default ? [] : [[name, setting]];
    });
    return Object.fromEntries(own);
  }
  const themeOf = (values: Values): Theme => ({
    name: book.nameOf(subject, book.activeOf(subject)) || (shown?.now.theme ?? ""),
    values: lookIn(values),
  });
  function tryOn(values: Values | undefined): void {
    presets?.tryOn(values && themeOf(values));
  }

  const isMine = (name: SettingName): boolean => shown?.from[name] === "user";
  async function attempt(act: () => Promise<unknown>): Promise<void> {
    desk.tellTrouble("", trouble);
    waitsFor += 1;
    try {
      await act();
    } catch (error) {
      desk.tellTrouble(whyNotSaved(error), trouble);
      isBehind = true;
    }
    waitsFor -= 1;
    if (waitsFor === 0 && isBehind) {
      draw();
    }
    list.querySelector(":focus")?.scrollIntoView({ block: "nearest" });
  }
  const set = (name: SettingName, value: unknown): Promise<void> =>
    attempt(() => session.set(name, value));
  function wear(theme: Theme): Promise<void> {
    worn = theme.name;
    return attempt(async () => presets?.wear(theme));
  }
  async function takeAllBack(): Promise<void> {
    const mine = takenBack.filter(isMine);
    await Promise.all(mine.filter((name) => name !== "theme").map((name) => set(name, undefined)));
    if (mine.includes("theme")) {
      await set("theme", undefined);
    }
  }
  function changed(values: Values): void {
    if (isHearing) {
      return;
    }
    const moved = rules.filter(([name]) => values.values[name]?.now !== handedOver[name]);
    handedOver = settingsIn(values);
    const [first, ...others] = moved;
    if (!first) {
      return;
    }
    const [name, rule] = first;
    const now = values.values[name]?.now;
    const theme = themeOf(values);
    if (presets && (others.length > 0 || theme.name !== shown?.now.theme)) {
      void wear(theme);
    } else {
      void set(name, optionCalled(String(now), rule) ?? now);
    }
  }
  book.reset = ({ id }) => void set(id as SettingName, undefined);

  function quietly(act: () => void): void {
    isHearing = true;
    act();
    isHearing = false;
  }
  function showRows(): void {
    if (!list.hidden) {
      editor.show();
    }
  }
  const beginCompare = (): void =>
    quietly(() => {
      book.copyToOther(subject);
      book.follow(given, worn);
    });
  function draw(): void {
    isBehind = waitsFor > 0;
    if (!shown || isBehind) {
      return;
    }
    const settings = shown;
    const page = pageSeen();
    const plain = listOf(subject, rules, { start: settings.without, now: settings.now });
    const values = Object.entries(plain.values).map(([name, value]) => [
      name,
      isColorName(name) && !list.hidden
        ? { ...value, auto: colorFollowed(name, page, settings) }
        : value,
    ]);
    given = { ...given, values: Object.fromEntries(values) };
    handedOver = settingsIn(given);
    const { theme } = settings.now;
    const isNewTheme = theme !== worn;
    worn = theme;
    quietly(() => {
      editor.tray.peek(false);
      book.follow(given, presets ? theme : undefined);
    });
    if (presets && isNewTheme) {
      beginCompare();
    }
    showRows();
    back.disabled = !takenBack.some(isMine);
  }
  return {
    list,
    foot,
    attempt,
    opened: (): void => say(trouble, ""),
    joinIn(node: HTMLElement): void {
      const isReadyHere = (key: KeyAction): boolean =>
        presets !== undefined && !list.hidden && key.isReady?.() !== false;
      listenWithin(
        node,
        editor.keys.map((key) => ({ ...key, isReady: () => isReadyHere(key) })),
      );
      node.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && editor.stepBack()) {
          event.preventDefault();
        }
      });
      for (const release of ["pointerup", "pointercancel", "keyup"]) {
        node.addEventListener(release, showRows);
      }
    },
    edit(isOpen: boolean): void {
      list.hidden = !isOpen;
      editor.compare.hidden = !isOpen;
      if (isOpen) {
        draw();
        beginCompare();
      } else {
        editor.find.clear();
        editor.endCompare();
      }
      showRows();
    },
    show(settings: Settings): void {
      shown = settings;
      draw();
    },
  };
}
