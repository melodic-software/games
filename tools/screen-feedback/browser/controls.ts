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

function setOff(key: HTMLElement, isOff: boolean): void {
  if (!(isOff || key.ariaDisabled)) {
    return;
  }
  const reason = word("controls.off");
  const help = key.title || (key.ariaDescription ?? "");
  const usual = help.replace(reason, "").trim();
  const next = isOff ? `${usual} ${reason}`.trim() : usual;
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
