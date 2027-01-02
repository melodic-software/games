import { nativeControls } from "../dom/native-controls.ts";

interface Seen {
  readonly name: string;
  readonly words: string;
  readonly key: string;
  readonly description: string;
  readonly unwrittenKey?: string;
}
type Lines = Omit<Seen, "words" | "unwrittenKey">;
interface Given {
  readonly attribute: "aria-label" | "aria-description";
  readonly words: string;
}

const withExplanation = ":is([title], [aria-description]):not(iframe)";
const valueHolders = "select, textarea";
const controls = `${nativeControls}, [role]`;
const becameOf = new WeakMap<Element, Given | "nothing">();

const plain = (words: string): string => words.replaceAll(/\s+/g, " ").trim();

export function linesOf(seen: Seen): Lines | undefined {
  const name = plain(seen.name);
  const words = plain(seen.words);
  const key = plain(seen.key) ? "" : plain(seen.unwrittenKey ?? "");
  const isNew = (line: string): boolean => line !== "" && !` ${words} `.includes(` ${line} `);
  const [explanation = ""] = [plain(seen.description), name].filter(isNew);
  const hasWords = /\p{L}/u.test(words);
  const shownName = !hasWords && isNew(name) ? name : "";
  const lines = { name: shownName, key, description: explanation === shownName ? "" : explanation };
  return Object.values(lines).some((line) => line !== "") ? lines : undefined;
}

function visibleTexts(node: Element): { readonly holder: Element; readonly words: string }[] {
  const found: { holder: Element; words: string }[] = [];
  const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { parentElement: holder, textContent } = texts.currentNode;
    if (holder?.checkVisibility() && !holder.closest(valueHolders)) {
      found.push({ holder, words: textContent ?? "" });
    }
  }
  return found;
}

function spokenWords(node: Element): string {
  const words = visibleTexts(node)
    .filter(({ holder }) => !holder.closest("kbd, [aria-hidden=true]"))
    .map((text) => text.words);
  const pictures = [...node.querySelectorAll("[alt], [aria-label]")].map(
    (one) => one.ariaLabel ?? one.getAttribute("alt") ?? "",
  );
  return plain([...words, ...pictures].join(" "));
}

function labelWords(control: HTMLElement): string {
  const labels = "labels" in control ? (control.labels as NodeListOf<HTMLElement> | null) : null;
  return [...(labels ?? [])].map(spokenWords).join(" ");
}

function labelOf(control: HTMLElement): string {
  const names = [control.ariaLabel ?? "", labelWords(control), control.getAttribute("alt") ?? ""];
  return names.map(plain).find((name) => name !== "") ?? "";
}

const hintIn = (control: HTMLElement): string =>
  control.matches(":placeholder-shown") ? (control.getAttribute("placeholder") ?? "") : "";

export function readLines(control: HTMLElement): Lines | undefined {
  const texts = visibleTexts(control);
  const join = (isKey: boolean): string =>
    texts
      .filter(({ holder }) => (holder.closest("kbd") !== null) === isKey)
      .map(({ words }) => words)
      .join(" ");
  return linesOf({
    name: labelOf(control),
    words: [join(false), labelWords(control), hintIn(control)].join(" "),
    key: join(true),
    description: control.ariaDescription ?? "",
    unwrittenKey: control.getAttribute("aria-keyshortcuts") ?? "",
  });
}

function controlAt(target: EventTarget | null | undefined): HTMLElement | undefined {
  let node = target instanceof Element ? target : null;
  while (node && !becameOf.has(node) && !node.matches(withExplanation)) {
    node = node.parentElement;
  }
  return node instanceof HTMLElement ? node : undefined;
}

export function controlUnder(target: EventTarget | null | undefined): HTMLElement | undefined {
  const control = controlAt(target);
  return control?.getAttribute("role") === "region" ? undefined : control;
}
export function controlWithFocus(target: EventTarget | null): HTMLElement | undefined {
  const control = controlAt(target);
  if (control === target) {
    return control;
  }
  const isControl = target instanceof Element && target.matches(controls);
  return isControl ? controlUnder(target) : undefined;
}

function withdrawLastTitle(control: HTMLElement): void {
  const last = becameOf.get(control);
  if (last && last !== "nothing" && control.getAttribute(last.attribute) === last.words) {
    control.removeAttribute(last.attribute);
  }
}

function roleOfTitle(control: HTMLElement, title: string): Given["attribute"] | undefined {
  const names = [labelOf(control), spokenWords(control)];
  if (names.every((name) => name === "")) {
    return "aria-label";
  }
  const saysMore = !names.includes(title) && !control.ariaDescription;
  return saysMore ? "aria-description" : undefined;
}

export function takeTitle(control: HTMLElement): void {
  const title = plain(control.title);
  if (title === "") {
    return;
  }
  withdrawLastTitle(control);
  const attribute = roleOfTitle(control, title);
  if (attribute) {
    control.setAttribute(attribute, title);
  }
  becameOf.set(control, attribute ? { attribute, words: title } : "nothing");
  control.removeAttribute("title");
}
