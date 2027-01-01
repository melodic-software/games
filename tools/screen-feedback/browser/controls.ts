import { type ControlValues, isControl, stateOfControl } from "../core/controls.ts";
import { word } from "./strings.ts";

export const isUsable = (now: ControlValues, name: string): boolean =>
  stateOfControl(now, name) === "shown";
export const isHidden = (now: ControlValues, name: string): boolean =>
  stateOfControl(now, name) === "hidden";
export const isAway = (node: HTMLElement): boolean => node.style.display === "none";

export function asControl<One extends HTMLElement>(name: string, node: One): One {
  if (isControl(name)) {
    node.dataset.control = name;
  }
  return node;
}

const helpBefore = new WeakMap<
  HTMLElement,
  { readonly usual: string; readonly whileOff: string }
>();
const asSentence = (words: string): string =>
  words === "" || /[.!?]$/.test(words) ? words : `${words}.`;

function setOff(key: HTMLElement, isOff: boolean): void {
  if (!(isOff || key.ariaDisabled)) {
    return;
  }
  const help = key.title || (key.ariaDescription ?? "");
  const before = helpBefore.get(key);
  const usual = before?.whileOff === help ? before.usual : help;
  const whileOff = `${asSentence(usual)} ${word("controls.off")}`.trim();
  helpBefore.set(key, { usual, whileOff });
  const next = isOff ? whileOff : usual;
  if (next !== help) {
    key.title = next;
  }
  key.ariaDisabled = isOff ? "true" : null;
}

export function openControls(root: ShadowRoot) {
  root.addEventListener(
    "click",
    (event) => {
      const [pressed] = event.composedPath();
      if (pressed instanceof Element && pressed.closest("[data-control][aria-disabled=true]")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    { capture: true },
  );
  return {
    show(now: ControlValues): void {
      for (const node of root.querySelectorAll<HTMLElement>("[data-control]")) {
        const state = stateOfControl(now, node.dataset.control ?? "");
        node.style.display = state === "hidden" ? "none" : "";
        if (node instanceof HTMLButtonElement) {
          setOff(node, state === "off");
        }
      }
    },
  };
}
