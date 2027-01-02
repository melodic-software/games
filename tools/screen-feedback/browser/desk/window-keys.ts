import { setLatched } from "@melodic-software/design-system";

import { asControl } from "../controls.ts";
import { quietButton } from "../keys.ts";
import type { PanelWindow } from "../slice.ts";
import { holdFocus } from "./hold-focus.ts";

interface Keyed {
  readonly window: PanelWindow;
  readonly key: HTMLButtonElement;
  readonly focus: ReturnType<typeof holdFocus>;
}
const isShown = ({ window }: Keyed): boolean => !window.node.hidden;

export function windowKeys(windows: readonly PanelWindow[], opens: (isAnyOpen: boolean) => void) {
  const keys = new Map(
    windows
      .filter(({ hasKeyElsewhere }) => hasKeyElsewhere === undefined)
      .map((window) => [window.name, keyFor(window)]),
  );
  const all = windows.flatMap((window) => {
    const key = keys.get(window.hasKeyElsewhere ?? window.name);
    return key ? [withKey(window, key)] : [];
  });

  function keyFor({ name, icon, title, help }: PanelWindow): HTMLButtonElement {
    const face = { words: "", icon, name: title, help, class: "opens-window" };
    const press = (): void => {
      const isOpen = all.some(
        ({ window }) => window.name === name && window.node.checkVisibility(),
      );
      openWindow(isOpen ? undefined : name);
    };
    const key: HTMLButtonElement = asControl(name, quietButton(face, press));
    return key;
  }
  function withKey(window: PanelWindow, key: HTMLButtonElement): Keyed {
    const { node } = window;
    node.hidden = true;
    node.classList.add("behind-key");
    for (const part of [key, node]) {
      part.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !node.hidden) {
          event.stopPropagation();
          openWindow();
          key.focus();
        }
      });
    }
    return { window, key, focus: holdFocus(node, key) };
  }
  function set({ window, key, focus }: Keyed, isOpen: boolean): void {
    const wasOpen = !window.node.hidden;
    window.node.hidden = !isOpen;
    if (isOpen !== wasOpen) {
      focus[isOpen ? "begin" : "end"]();
    }
    if (isOpen && !wasOpen) {
      const { node } = window;
      for (const holder of [node.parentElement, ...node.children]) {
        holder?.scrollTo({ top: 0, behavior: "instant" });
      }
      window.opened?.();
    }
    if (isOpen) {
      key.focus();
    }
  }
  function openWindow(name?: string): void {
    opens(name !== undefined);
    for (const one of all) {
      set(one, one.window.name === name);
    }
    for (const key of keys.values()) {
      const isLatched = all.some((one) => one.key === key && isShown(one));
      if (isLatched !== (key.ariaPressed === "true")) {
        setLatched(key, isLatched);
      }
    }
  }
  function showOffered(): void {
    for (const { window, key } of all) {
      if (window.hasKeyElsewhere === undefined) {
        key.hidden = window.isOffered?.() === false;
      }
      if (key.hidden && !window.node.hidden) {
        openWindow();
      }
    }
  }
  return { keys: [...keys.values()], openWindow, showOffered };
}
