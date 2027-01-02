import { make, say, setWords } from "@melodic-software/design-system";

import type { ActionInList, ListOfPage } from "../../adapter.ts";
import { quietButton } from "../../keys.ts";
import { openRows } from "../../rows.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { pressesIn } from "./press-under-way.ts";

type Entry = ListOfPage["entries"][number];
interface ActionInEntry extends ActionInList {
  readonly titleOfEntry: string;
}

interface Answer {
  readonly words: string;
  readonly isAbove: boolean;
  readonly roomBefore: number;
}
interface Part<Item> {
  readonly node: HTMLElement;
  show(item: Item): void;
}
const noAnswer: Answer = { words: "", isAbove: false, roomBefore: 0 };

const nameOf = (...ids: readonly string[]): string => JSON.stringify(ids);
const topOf = (element: Element): number => element.getBoundingClientRect().top;
const heightOf = (element: Element): number => element.getBoundingClientRect().height;

function openParts<Item extends { readonly id: string }>(
  list: HTMLElement,
  build: (id: string) => Part<Item>,
) {
  const rows = openRows(list);
  let parts = new Map<string, Part<Item>>();
  return (items: readonly Item[]): void => {
    const before = parts;
    const times = new Map<string, number>();
    parts = new Map();
    for (const item of items) {
      const { id } = item;
      const time = times.get(id) ?? 0;
      times.set(id, time + 1);
      const place = nameOf(id, String(time));
      const part = before.get(place) ?? build(id);
      part.show(item);
      parts.set(place, part);
    }
    rows.show([...parts].map(([key, { node }]) => ({ key, content: "", draw: () => node })));
  };
}

export const pageLists: PanelSlice = ({ page, screen }) => {
  screen.wear(new URL("../../value-rows.css", import.meta.url).href);
  screen.wear(new URL("./page-lists.css", import.meta.url).href);
  const news = make("p", { class: "unseen", role: "status" });
  const told = make("p", { class: "told" });
  const lists = make("div", { class: "settings-body page-lists" });
  const node = make(
    "section",
    { class: "settings", "aria-label": word("lists.title") },
    news,
    told,
    lists,
  );
  let drawn = "";
  let keys = new Map<string, HTMLButtonElement>();
  let answerNodes = new Map<string, HTMLElement>();
  const presses = pressesIn(lists, show);

  const entryOf = (name: string): HTMLElement | null | undefined =>
    answerNodes.get(name)?.closest("li");
  const scrollers = (): Element[] => [lists, ...(node.parentElement ? [node.parentElement] : [])];
  function isSeenWhole(element: Element): boolean {
    const { top, bottom } = element.getBoundingClientRect();
    return scrollers().every((one) => {
      const seen = one.getBoundingClientRect();
      return top >= seen.top && bottom <= seen.bottom;
    });
  }
  function scrollTo(key: Element, top: number): void {
    for (const one of scrollers()) {
      one.scrollTop += topOf(key) - top;
    }
  }
  function put(at: HTMLElement, isAbove: boolean): void {
    const entry = at.closest("li");
    (isAbove ? entry?.querySelector(".entry-text") : entry)?.append(at);
    at.classList.toggle("above", isAbove);
  }
  function write(at: HTMLElement, { words, isAbove, roomBefore }: Answer): void {
    at.textContent = words;
    put(at, isAbove);
    at.closest("li")?.style.setProperty("--room-before", `${roomBefore}px`);
  }
  function answer(entry: string, action: string, words: string, top: number): void {
    const at = answerNodes.get(entry);
    const key = keys.get(action);
    news.textContent = words;
    say(told, at ? "" : words);
    if (!(at && key)) {
      return;
    }
    const { paddingTop } = getComputedStyle(at.closest("li") ?? at);
    const heightBefore = heightOf(at) + Number.parseFloat(paddingTop);
    lists.style.removeProperty("--room-below");
    write(at, { ...noAnswer, words });
    const isAbove = Math.abs(topOf(key) - top) >= 1 || !isSeenWhole(at);
    put(at, isAbove);
    scrollTo(key, top);
    const tooLow = topOf(key) - top;
    write(at, { words, isAbove, roomBefore: Math.min(Math.max(0, -tooLow), heightBefore) });
    lists.style.setProperty("--room-below", `${Math.max(0, tooLow)}px`);
    scrollTo(key, top);
  }
  const offeredNow = (list: string, entry: string, action: string): ActionInList | undefined =>
    page
      .lists()
      .find(({ id }) => id === list)
      ?.entries.find(({ id }) => id === entry)
      ?.actions.find(({ id }) => id === action);
  async function refusalOf(list: string, entry: string, action: string): Promise<string> {
    try {
      await page.act(list, entry, action);
      return "";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
  async function act(list: string, entry: string, action: string): Promise<void> {
    const offered = offeredNow(list, entry, action);
    if (!offered) {
      return;
    }
    const name = nameOf(list, entry, action);
    const refusal = offered.disabledReason ?? (await refusalOf(list, entry, action));
    await presses.ended();
    const key = keys.get(name);
    const top = key ? topOf(key) : 0;
    show();
    answer(nameOf(list, entry), name, refusal, top);
  }
  function actionOf(list: string, entry: string, action: string): Part<ActionInEntry> {
    const key = quietButton({ words: "", name: "" }, () => void act(list, entry, action));
    let shown = "";
    return {
      node: key,
      show({ title, disabledReason, titleOfEntry }) {
        keys.set(nameOf(list, entry, action), key);
        const name = `${title}: ${titleOfEntry}`;
        const next = JSON.stringify([name, disabledReason]);
        if (next !== shown) {
          shown = next;
          setWords(key, title);
          key.ariaLabel = name;
          key.title = disabledReason ?? name;
          key.ariaDisabled = disabledReason === undefined ? null : "true";
        }
      },
    };
  }
  function entryIn(list: string, entry: string): Part<Entry> {
    const title = make("span");
    const description = make("p", { class: "told" });
    const actions = make("div", { class: "keys" });
    const at = make("p", { class: "told answer" });
    const showActions = openParts(actions, (action) => actionOf(list, entry, action));
    return {
      node: make(
        "li",
        { tabindex: -1 },
        make("div", { class: "entry-text" }, title, description),
        actions,
        at,
      ),
      show(now) {
        answerNodes.set(nameOf(list, entry), at);
        say(title, now.title);
        say(description, now.description ?? "");
        showActions(now.actions.map((one) => ({ ...one, titleOfEntry: now.title })));
      },
    };
  }
  function listOf(list: string): Part<ListOfPage> {
    const title = make("h3");
    const entries = make("ul");
    const showEntries = openParts(entries, (entry) => entryIn(list, entry));
    const section = make("section", {}, title, entries);
    return {
      node: section,
      show(now) {
        section.ariaLabel = now.title;
        say(title, now.title);
        showEntries(now.entries);
      },
    };
  }
  const showLists = openParts(lists, listOf);

  function entriesFromFocused(): readonly string[] {
    const names = [...answerNodes.keys()];
    const at = names.findIndex((entry) => entryOf(entry)?.matches(":focus-within"));
    return at < 0 ? [] : [...names.slice(at), ...names.slice(0, at).toReversed()];
  }
  function draw(all: readonly ListOfPage[]): void {
    const nearest = entriesFromFocused();
    keys = new Map();
    answerNodes = new Map();
    showLists(all);
    if (!lists.matches(":focus-within")) {
      entryOf(nearest.find((entry) => answerNodes.has(entry)) ?? "")?.focus();
    }
  }
  function show(): void {
    if (node.hidden || presses.isUnderWay()) {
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
      say(news, "");
      say(told, "");
      for (const at of answerNodes.values()) {
        write(at, noAnswer);
      }
      lists.style.removeProperty("--room-below");
      drawn = "";
      show();
    },
    show,
  };
};
