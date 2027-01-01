import { make, say } from "@melodic-software/design-system";

import type { ActionInList, ListOfPage } from "../../adapter.ts";
import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

type Entry = ListOfPage["entries"][number];

interface Answer {
  readonly words: string;
  readonly isAbove: boolean;
}

const nameOf = (...ids: readonly string[]): string => JSON.stringify(ids);
const topOf = (element: Element): number => element.getBoundingClientRect().top;

export const pageLists: PanelSlice = ({ page, screen }) => {
  screen.wear(new URL("../../value-rows.css", import.meta.url).href);
  screen.wear(new URL("./page-lists.css", import.meta.url).href);
  const told = make("p", { class: "told", role: "status" });
  const lists = make("div", { class: "settings-body page-lists" });
  const node = make(
    "section",
    { class: "settings", "aria-label": word("lists.title") },
    told,
    lists,
  );
  let drawn = "";
  let keys = new Map<string, HTMLButtonElement>();
  let answerNodes = new Map<string, HTMLElement>();
  const answers = new Map<string, Answer>();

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
  function keepAt(key: Element, top: number): void {
    scrollTo(key, top);
    const isMissing = topOf(key) - top;
    if (isMissing > 0) {
      lists.style.setProperty("--room-below", `${isMissing}px`);
      scrollTo(key, top);
    }
  }
  function write(at: HTMLElement, { words, isAbove }: Answer): void {
    at.textContent = words;
    at.classList.toggle("above", isAbove);
  }
  function answer(entry: string, action: string, words: string, top: number): void {
    const at = answerNodes.get(entry);
    const key = keys.get(action);
    say(told, at ? "" : words);
    if (!(at && key)) {
      return;
    }
    lists.style.removeProperty("--room-below");
    write(at, { words, isAbove: false });
    const isAbove = Math.abs(topOf(key) - top) >= 1 || !isSeenWhole(at);
    at.classList.toggle("above", isAbove);
    keepAt(key, top);
    answers.set(entry, { words, isAbove });
  }
  async function refusalOf(list: string, entry: Entry, action: ActionInList): Promise<string> {
    try {
      await page.act(list, entry.id, action.id);
      return "";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }
  async function act(list: string, entry: Entry, action: ActionInList): Promise<void> {
    const name = nameOf(list, entry.id, action.id);
    const refusal = action.disabledReason ?? (await refusalOf(list, entry, action));
    const key = keys.get(name);
    const top = key ? topOf(key) : 0;
    show();
    answer(nameOf(list, entry.id), name, refusal, top);
  }
  function drawAction(list: string, entry: Entry, action: ActionInList): HTMLElement {
    const { title, disabledReason } = action;
    const key = quietKey(
      { words: title, name: `${title}: ${entry.title}` },
      () => void act(list, entry, action),
    );
    if (disabledReason !== undefined) {
      key.ariaDisabled = "true";
      key.title = disabledReason;
    }
    keys.set(nameOf(list, entry.id, action.id), key);
    return key;
  }
  function drawAnswer(entry: string): HTMLElement {
    const at = make("p", { class: "told answer", role: "status" });
    write(at, answers.get(entry) ?? { words: "", isAbove: false });
    answerNodes.set(entry, at);
    return at;
  }
  const drawEntry = (list: string, entry: Entry): HTMLElement =>
    make(
      "li",
      {},
      make("span", {}, entry.title),
      entry.description === undefined ? undefined : make("p", { class: "told" }, entry.description),
      make("div", { class: "keys" }, ...entry.actions.map((one) => drawAction(list, entry, one))),
      drawAnswer(nameOf(list, entry.id)),
    );
  function draw(all: readonly ListOfPage[]): void {
    const focused = [...keys].find(([, key]) => key.matches(":focus"))?.[0];
    keys = new Map();
    answerNodes = new Map();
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
      answers.clear();
      lists.style.removeProperty("--room-below");
      drawn = "";
      show();
    },
    show,
  };
};
