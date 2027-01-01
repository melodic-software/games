import { make, say } from "../dom/element.ts";
import { type IconName, icon, type OwnIcon } from "./icon.ts";

interface CapFace {
  readonly words: string;
  readonly shortcut?: string;
  readonly icon?: IconName | OwnIcon;
  readonly name?: string;
  readonly class?: string;
}

type CapLook = "small" | "square" | "go" | "latch";

/** A pale cap that stands on the panel. Pressing it does something at once. */
export function cap(
  { words, shortcut, icon: picture, name, class: own = "" }: CapFace,
  press: () => void,
  ...looks: readonly CapLook[]
): HTMLButtonElement {
  return make(
    "button",
    {
      type: "button",
      class: ["cap", ...looks, own].join(" ").trim(),
      "aria-label": name,
      title: name,
      onclick: press,
    },
    picture && icon(picture),
    make("span", { class: "cap-words" }, words),
    shortcut ? make("kbd", {}, shortcut) : undefined,
  );
}

/** Puts other words on a key. Its picture and its shortcut stay. */
export function setWords(node: HTMLButtonElement, words: string): void {
  say(node.querySelector(".cap-words") as Element, words);
}

/** A flat key for looking around. It lies lower than a cap, which decides something. */
export function quietKey(
  { words, shortcut, icon: picture, name, class: own = "" }: CapFace,
  press: () => void,
): HTMLButtonElement {
  return make(
    "button",
    {
      type: "button",
      class: `quiet ${own}`.trim(),
      "aria-label": name,
      title: name,
      onclick: press,
    },
    picture && icon(picture),
    make("span", { class: "cap-words" }, words),
    shortcut ? make("kbd", {}, shortcut) : undefined,
  );
}

/** A cap that stays down once pressed, with a lamp that says so. */
export function setLatched(node: HTMLElement, isDown: boolean): void {
  node.setAttribute("aria-pressed", String(isDown));
}
