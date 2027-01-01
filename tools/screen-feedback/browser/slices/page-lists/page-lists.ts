import { make, say } from "@melodic-software/design-system";

import type { ActionInList, ListOfPage } from "../../adapter.ts";
import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

type Entry = ListOfPage["entries"][number];

interface Answer {
  readonly words: string;
  readonly isAbove: boolean;
  readonly height: number;
}
interface Focused {
  readonly action: string;
  readonly entries: readonly string[];
}
const noAnswer: Answer = { words: "", isAbove: false, height: 0 };

const nameOf = (...ids: readonly string[]): string => JSON.stringify(ids);
const topOf = (element: Element): number => element.getBoundingClientRect().top;
const heightOf = (element: Element): number => element.getBoundingClientRect().height;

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
  const answers = new Map<string, Answer>();

  const entryOf = (name: string): HTMLElement | null | undefined =>
    answerNodes.get(name)?.parentElement;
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
  function write(at: HTMLElement, { words, isAbove, height }: Answer): void {
    at.textContent = words;
    at.classList.toggle("above", isAbove);
    at.style.minHeight = `${height}px`;
  }
  function answer(entry: string, action: string, words: string, top: number): void {
    const at = answerNodes.get(entry);
    const key = keys.get(action);
    news.textContent = words;
    say(told, at ? "" : words);
    if (!(at && key)) {
      return;
    }
    const heightBefore = heightOf(at);
    lists.style.removeProperty("--room-below");
    write(at, { ...noAnswer, words });
    const isAbove = Math.abs(topOf(key) - top) >= 1 || !isSeenWhole(at);
    at.classList.toggle("above", isAbove);
    scrollTo(key, top);
    const tooLow = topOf(key) - top;
    const height = tooLow < 0 ? heightOf(at) + Math.min(-tooLow, heightBefore) : 0;
    write(at, { words, isAbove, height });
    lists.style.setProperty("--room-below", `${Math.max(0, tooLow)}px`);
    scrollTo(key, top);
    answers.set(entry, { words, isAbove, height });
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
    const at = make("p", { class: "told answer" });
    write(at, answers.get(entry) ?? noAnswer);
    answerNodes.set(entry, at);
    return at;
  }
  const drawEntry = (list: string, entry: Entry): HTMLElement =>
    make(
      "li",
      { tabindex: -1 },
      make("span", {}, entry.title),
      entry.description === undefined ? undefined : make("p", { class: "told" }, entry.description),
      make("div", { class: "keys" }, ...entry.actions.map((one) => drawAction(list, entry, one))),
      drawAnswer(nameOf(list, entry.id)),
    );
  function focusedNow(): Focused {
    const names = [...answerNodes.keys()];
    const at = names.findIndex((entry) => entryOf(entry)?.matches(":focus-within"));
    return {
      action: [...keys].find(([, key]) => key.matches(":focus"))?.[0] ?? "",
      entries: at < 0 ? [] : [...names.slice(at), ...names.slice(0, at).toReversed()],
    };
  }
  function focusAgain({ action, entries }: Focused): void {
    const nearest = entries.find((entry) => answerNodes.has(entry)) ?? "";
    (keys.get(action) ?? entryOf(nearest))?.focus();
  }
  function draw(all: readonly ListOfPage[]): void {
    const focused = focusedNow();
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
    focusAgain(focused);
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
      say(news, "");
      say(told, "");
      answers.clear();
      lists.style.removeProperty("--room-below");
      drawn = "";
      show();
    },
    show,
  };
};
