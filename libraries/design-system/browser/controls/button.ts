import { make, say } from "../dom/element.ts";
import { type IconName, icon, type OwnIcon } from "./icon.ts";

interface ButtonFace {
  readonly words: string;
  readonly shortcut?: string;
  readonly icon?: IconName | OwnIcon;
  readonly name?: string;
  readonly class?: string;
}

type ButtonLook = "small" | "square" | "go" | "latch";

/** A raised button that stands on the panel. Pressing it does something at once. */
export function button(
  { words, shortcut, icon: picture, name, class: own = "" }: ButtonFace,
  press: () => void,
  ...looks: readonly ButtonLook[]
): HTMLButtonElement {
  return make(
    "button",
    {
      type: "button",
      class: ["button", ...looks, own].join(" ").trim(),
      "aria-label": name,
      title: name,
      onclick: press,
    },
    picture && icon(picture),
    make("span", { class: "button-words" }, words),
    shortcut ? make("kbd", {}, shortcut) : undefined,
  );
}

/** Puts other words on a button. Its picture and its shortcut stay. */
export function setWords(node: HTMLButtonElement, words: string): void {
  say(node.querySelector(".button-words") as Element, words);
}

/** A flat button for looking around. It lies lower than a raised button, which decides something. */
export function quietButton(
  { words, shortcut, icon: picture, name, class: own = "" }: ButtonFace,
  press: () => void,
): HTMLButtonElement {
  return make(
    "button",
    {
      type: "button",
      class: `quiet-button ${own}`.trim(),
      "aria-label": name,
      title: name,
      onclick: press,
    },
    picture && icon(picture),
    make("span", { class: "button-words" }, words),
    shortcut ? make("kbd", {}, shortcut) : undefined,
  );
}

/** A button that stays down once pressed, with a lamp that says so. */
export function setLatched(node: HTMLElement, isDown: boolean): void {
  node.setAttribute("aria-pressed", String(isDown));
}
