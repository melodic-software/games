import { hasTouchKeys, listenWithin, make, openMenu, say } from "@melodic-software/design-system";

import type { Theme } from "#core/built-in.ts";
import type { ThemeChange } from "#core/change-themes.ts";
import { type ContrastFault, contrastFaults } from "#core/contrast-faults.ts";
import { lookNames, lookRules, rulesOfLook } from "#core/look-rules.ts";
import { differing, type Settings, type ThemeOnShelf } from "#core/settings.ts";
import type { PageSeen } from "#core/theme-colors.ts";
import { fileNameOf, textOfTheme } from "#core/theme-file.ts";

import { asControl } from "../../controls.ts";
import { quietKey } from "../../keys.ts";
import { whyNotSaved } from "../../refused-words.ts";
import { saveFile } from "../../save-file.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { valueRows } from "../../value-rows.ts";
import { nameField } from "./name-field.ts";
import { themeCard } from "./theme-card.ts";

const aboutThemes = {
  name: "themes",
  icon: {
    name: "themes",
    lines:
      "M8 2.200a5.800 5.800 0 1 0 0 11.600c1.200 0 1.300-1 .9-1.700-.5-1 .1-1.900 1.200-1.900h1.700a2 2 0 0 0 2-2A5.900 5.900 0 0 0 8 2.200M4.800 8.300h.1M6.200 5.300h.1M9.700 5.200h.1",
  },
  title: word("themes.open"),
  help: word("themes.help"),
} as const;

const fromWhom = {
  tool: "themes.fromTool",
  repository: "themes.fromRepository",
  user: "themes.fromUser",
} as const;
const titleOf = (name: ContrastFault["front"]): string => rulesOfLook[name].title;
const roundedDown = (ratio: number): string => (Math.floor(ratio * 10) / 10).toFixed(1);

export const themesKey: PanelSlice = ({ openWindow }) => {
  const { name, title, icon, help } = aboutThemes;
  const key = quietKey({ words: title, icon, help }, () => openWindow(name));
  return { node: asControl(name, key), place: "first", show: () => undefined };
};

type Actions = readonly { readonly words: string; readonly choose: () => void }[];

const themesWindow: PanelSlice<"set" | "changeThemes"> = (desk) => {
  const { session, pageSeen, hasRepository } = desk;
  desk.screen.wear(new URL("./themes.css", import.meta.url).href);
  let shown: Settings | undefined;
  let page: PageSeen | undefined;
  let cards: readonly ReturnType<typeof themeCard>[] = [];
  let drawn = "";
  let deleted: { readonly theme: ThemeOnShelf; readonly wasChosen: boolean } | undefined;

  const about = make("p", { class: "themes-about", role: "status" });
  const faults = make("ul", { class: "themes-faults" });
  const list = make("ul", { class: "themes-list", "aria-label": word("themes.open") });
  const told = make("span", { class: "told", role: "status" });
  const naming = nameField();
  const undo = quietKey(
    { words: word("themes.undo"), icon: "undo", help: word("themes.undoHelp") },
    () => void bringBack(),
  );
  undo.hidden = true;

  function tell(words: string, back?: typeof deleted): void {
    say(told, words);
    deleted = back;
    undo.hidden = back === undefined;
  }
  async function attempt(act: () => Promise<string>): Promise<void> {
    try {
      tell(await act());
    } catch (error) {
      tell(whyNotSaved(error));
    }
  }
  const change = async (one: ThemeChange): Promise<string> =>
    (await session.changeThemes(one)) ?? "";
  const kept = (name: string | undefined): string => (name ? word("themes.kept", { name }) : "");

  const rows = valueRows({
    subject: aboutThemes.name,
    rules: lookRules,
    desk,
    takeBack: { words: word("themes.reset"), icon: "undo", help: word("themes.resetHelp") },
    takenBack: [...lookNames, "theme"],
    startsOpen: true,
    sets: {
      all: () => shown?.themes ?? [],
      wear: (theme) => change({ act: "wear", theme }),
      tryOn: (theme) => desk.tryOn(theme?.values),
    },
  });
  const isEditing = (): boolean => !rows.list.hidden;
  const edit = quietKey(
    { words: word("themes.customize"), icon: "sliders", help: word("themes.customizeHelp") },
    () => {
      rows.edit(!isEditing());
      edit.ariaExpanded = String(isEditing());
      draw();
      edit.scrollIntoView({ block: isEditing() ? "start" : "nearest" });
    },
  );
  rows.edit(false);
  edit.ariaExpanded = "false";
  let last: Theme | undefined;

  const saveAs = quietKey({ words: word("themes.saveAs"), help: word("themes.saveAsHelp") }, () => {
    const { theme = "" } = shown?.now ?? {};
    const isBuiltIn = themeNamed(theme)?.from === "tool";
    const mine = word("themes.mine", { name: theme.toLocaleLowerCase() });
    naming.ask(isBuiltIn ? mine : theme, saveAs, (name) => finishNaming({ act: "save", name }));
  });
  const finishNaming = (one: ThemeChange): void =>
    void attempt(async () => {
      const name = await change(one);
      naming.close();
      return word("themes.saved", { name });
    });
  const pick = make("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
    onchange() {
      const [file] = pick.files ?? [];
      if (file) {
        void attempt(async () => {
          const name = await change({ act: "import", text: await file.text(), from: file.name });
          return word("themes.imported", { name });
        });
      }
      pick.value = "";
    },
  });
  const importOne = quietKey(
    { words: word("themes.import"), help: word("themes.importHelp") },
    () => pick.click(),
  );
  const give = quietKey(
    { words: word("themes.setAsDefault"), help: word("themes.setAsDefaultHelp") },
    () =>
      void attempt(async () => {
        await change({ act: "give" });
        return word("themes.isDefault");
      }),
  );

  const themeNamed = (name: string): ThemeOnShelf | undefined =>
    shown?.themes.find((theme) => theme.name === name);
  const choose = (name: string): Promise<void> =>
    attempt(async () => kept(await session.set("theme", name)));

  async function bringBack(): Promise<void> {
    const { theme, wasChosen } = deleted ?? {};
    if (theme) {
      const { name, values } = theme;
      await attempt(async () => {
        await change({ act: "keep", theme: { name, values } });
        return "";
      });
      await (wasChosen && choose(name));
    }
  }
  async function drop(theme: ThemeOnShelf): Promise<void> {
    const { name } = theme;
    const wasChosen = shown?.now.theme === name;
    try {
      const keptAs = kept(await session.changeThemes({ act: "drop", name }));
      tell(`${word("themes.deleted", { name })}. ${keptAs}`.trim(), { theme, wasChosen });
    } catch (error) {
      tell(whyNotSaved(error));
    }
  }
  function actionsOn(theme: ThemeOnShelf, beside: HTMLElement): Actions {
    const { name } = theme;
    const text = textOfTheme(theme);
    const duplicate = (): Promise<void> =>
      attempt(async () => {
        const copy = await change({ act: "import", text, from: name });
        return word("themes.saved", { name: copy });
      });
    const exportFile = (): Promise<void> =>
      attempt(async () => {
        const file = new Blob([text], { type: "application/json" });
        const isSaved = await saveFile(`${fileNameOf(name)}.json`, file);
        return isSaved ? word("themes.exported", { name }) : "";
      });
    const rename = (): void =>
      naming.ask(name, beside, (wished) => finishNaming({ act: "rename", name, wished }));
    return [
      { words: word("themes.duplicate"), choose: () => void duplicate() },
      { words: word("themes.export"), choose: () => void exportFile() },
      ...(theme.from === "user"
        ? [
            { words: word("themes.rename"), choose: rename },
            { words: word("themes.delete"), choose: () => void drop(theme) },
          ]
        : []),
    ];
  }

  function drawCards({ themes: shelf, now }: Settings, page: PageSeen): void {
    const next = JSON.stringify([shelf, page]);
    if (next !== drawn) {
      drawn = next;
      const held = cards.find(({ node: card }) => card.matches(":focus-within"))?.name;
      cards = shelf.map((theme) =>
        themeCard(theme, {
          page,
          choose: () => void choose(theme.name),
          offer: (beside) => void openMenu(beside, theme.name, actionsOn(theme, beside)),
        }),
      );
      list.replaceChildren(...cards.map((card) => card.node));
      cards.find(({ name }) => name === held)?.key.focus({ preventScroll: true });
    }
    for (const { name, key } of cards) {
      key.ariaPressed = String(name === now.theme);
    }
  }
  function drawAbout({ now, from }: Settings, page: PageSeen): void {
    const found = contrastFaults(page, now);
    const count = lookNames.filter((name) => from[name] === "user").length;
    const canPeek = last !== undefined && !isEditing() && !hasTouchKeys();
    const parts = [
      word(fromWhom[themeNamed(now.theme)?.from ?? "tool"], { name: now.theme }),
      ...(count > 0 ? [word("themes.changes", { count })] : []),
      found.length > 0
        ? word("themes.contrastLow", { count: found.length })
        : word("themes.contrast"),
      ...(canPeek ? [word("themes.hold", { name: last?.name ?? "" })] : []),
    ];
    say(about, parts.join(" · "));
    faults.replaceChildren(
      ...found.map(({ front, ground, seen, least }) => {
        const names = { front: titleOf(front), ground: titleOf(ground) };
        return make("li", {}, word("themes.fault", { ...names, seen: roundedDown(seen), least }));
      }),
    );
  }
  function draw(): void {
    if (shown && page && !node.hidden) {
      drawAbout(shown, page);
      drawCards(shown, page);
      rows.show(shown);
    }
  }
  const node = make(
    "section",
    { class: "settings", "aria-label": aboutThemes.title },
    make(
      "div",
      { class: "settings-body", tabindex: -1 },
      about,
      faults,
      list,
      make(
        "div",
        { class: "extras themes-keys" },
        edit,
        saveAs,
        importOne,
        hasRepository ? give : undefined,
        pick,
      ),
      naming.node,
      make("div", { class: "themes-told" }, told, undo),
      rows.list,
    ),
    rows.foot,
  );
  rows.joinIn(node);
  listenWithin(node, [
    {
      keys: ["x"],
      shown: "X",
      does: word("themes.holdHelp"),
      group: aboutThemes.title,
      isReady: () => last !== undefined && !isEditing(),
      press: () => desk.tryOn(last?.values),
      letGo: () => desk.tryOn(undefined),
    },
  ]);
  const lookOf = ({ now }: Settings): Theme => ({ name: now.theme, values: differing(now) });
  function noteLast(before: Settings | undefined, next: Settings): void {
    if (before && before.now.theme !== next.now.theme) {
      const [was, is] = [lookOf(before), lookOf(next)];
      last = JSON.stringify(was.values) === JSON.stringify(is.values) ? last : was;
    }
  }
  return {
    ...aboutThemes,
    node,
    place: "window",
    atFirst: "closed",
    hasKeyElsewhere: "settings",
    opened() {
      tell("");
      rows.opened();
      draw();
    },
    show({ settings: next }) {
      if (next !== shown || page !== pageSeen()) {
        noteLast(shown, next);
        shown = next;
        page = pageSeen();
        draw();
      }
    },
  };
};

export const themes: PanelSlice<"set" | "changeThemes"> = Object.assign(themesWindow, {
  settings: ["controls.themes"] as const,
});
