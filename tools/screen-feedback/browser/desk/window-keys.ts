import { setLatched } from "@melodic-software/design-system";

import { asControl } from "../controls.ts";
import { quietKey } from "../keys.ts";
import type { PanelWindow } from "../slice.ts";
import { holdFocus } from "./hold-focus.ts";

interface Keyed {
  readonly window: PanelWindow;
  readonly key: HTMLButtonElement;
  readonly focus: ReturnType<typeof holdFocus>;
}

export function windowKeys(windows: readonly PanelWindow[], opens: (isAnyOpen: boolean) => void) {
  const all = windows.map(withKey);

  function withKey(window: PanelWindow): Keyed {
    const { name, icon, title, help, node } = window;
    const face = { words: "", icon, name: title, help, class: "opens-window" };
    const press = (): void => openWindow(node.checkVisibility() ? undefined : name);
    const key = asControl(name, quietKey(face, press));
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
      setLatched(key, isOpen);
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
  }
  function showOffered(): void {
    for (const { window, key } of all) {
      key.hidden = window.isOffered?.() === false;
      if (key.hidden && !window.node.hidden) {
        openWindow();
      }
    }
  }
  return { keys: all.map(({ key }) => key), openWindow, showOffered };
}
