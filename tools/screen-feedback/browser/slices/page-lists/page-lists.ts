import { make, say } from "@melodic-software/design-system";

import { isTouching } from "#core/shapes.ts";

import type { ActionInList, ListOfPage } from "../../adapter.ts";
import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

type Entry = ListOfPage["entries"][number];

const nameOf = (list: string, entry: Entry, action: ActionInList): string =>
  JSON.stringify([list, entry.id, action.id]);

export const pageLists: PanelSlice = ({ page, screen }) => {
  screen.wear(new URL("../../value-rows.css", import.meta.url).href);
  screen.wear(new URL("./page-lists.css", import.meta.url).href);
  const told = make("p", { class: "told", role: "status" });
  const lists = make("div", { class: "settings-body page-lists" });
  const node = make(
    "section",
    { class: "settings", "aria-label": word("lists.title") },
    lists,
    told,
  );
  let drawn = "";
  let keys = new Map<string, HTMLButtonElement>();

  function answer(action: string, words: string): void {
    told.classList.remove("at-top");
    say(told, words);
    const key = keys.get(action)?.getBoundingClientRect();
    const isOverKey = key !== undefined && isTouching(told.getBoundingClientRect(), key);
    told.classList.toggle("at-top", isOverKey);
  }
  async function act(list: string, entry: Entry, action: ActionInList): Promise<void> {
    say(told, "");
    let refusal = "";
    try {
      await page.act(list, entry.id, action.id);
    } catch (error) {
      refusal = error instanceof Error ? error.message : String(error);
    }
    show();
    answer(nameOf(list, entry, action), refusal);
  }
  function drawAction(list: string, entry: Entry, action: ActionInList): HTMLElement {
    const { title, refusedBecause } = action;
    const name = nameOf(list, entry, action);
    const key = quietKey({ words: title, name: `${title}: ${entry.title}` }, () =>
      refusedBecause === undefined ? void act(list, entry, action) : answer(name, refusedBecause),
    );
    if (refusedBecause !== undefined) {
      key.ariaDisabled = "true";
      key.title = refusedBecause;
    }
    keys.set(name, key);
    return key;
  }
  const drawEntry = (list: string, entry: Entry): HTMLElement =>
    make(
      "li",
      {},
      make("span", {}, entry.title),
      entry.about === undefined ? undefined : make("p", { class: "told" }, entry.about),
      make("div", { class: "keys" }, ...entry.actions.map((one) => drawAction(list, entry, one))),
    );
  function draw(all: readonly ListOfPage[]): void {
    const focused = [...keys].find(([, key]) => key.matches(":focus"))?.[0];
    keys = new Map();
    lists.replaceChildren(
      ...all.map(({ id, title, entries }) =>
        make(
          "section",
          { "aria-label": title },
          make("h3", {}, title),
          make("ul", {}, ...entries.map((one) => drawEntry(id, one))),
        ),
      ),
    );
    keys.get(focused ?? "")?.focus();
  }
  function show(): void {
    if (node.hidden) {
      return;
    }
    const all = page.lists();
    const next = JSON.stringify(all);
    if (next !== drawn) {
      drawn = next;
      draw(all);
    }
  }
  return {
    node,
    place: "window",
    name: "lists",
    icon: "list",
    title: word("lists.title"),
    help: word("lists.help"),
    atFirst: "closed",
    isOffered: () => page.offers("lists"),
    opened() {
      say(told, "");
      show();
    },
    show,
  };
};
