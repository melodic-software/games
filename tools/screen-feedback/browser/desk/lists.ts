import { make, radioGroup } from "@melodic-software/design-system";

import type { Way } from "../../core/panes.ts";
import { asControl, isAway } from "../controls.ts";
import type { PanelWindow, View } from "../slice.ts";
import { word } from "../strings.ts";
import { type Home, type KeepPlacement, ownWindow } from "./own-window.ts";

interface Around {
  readonly home: Home;
  readonly keepPlacement: KeepPlacement;
}

export function openLists(windows: readonly PanelWindow[], { home, keepPlacement }: Around) {
  const all = windows.map((window) => {
    const { name, node, head, atHead = [] } = window;
    const own = head && ownWindow({ name, node, handle: head.handle, home, keepPlacement });
    head?.keys.append(...(own?.keys ?? []));
    const pane = home.paneOf(name);
    const keysOfPane = head?.keys ?? make("header", {}, pane.heading);
    if (!head) {
      pane.putKeysAround(pane.heading);
      pane.node.append(keysOfPane, node);
    }
    for (const part of [node, pane.node, ...(own ? [own.pullOut] : [])]) {
      asControl(name, part);
    }
    return { window, own, keysOfPane, keys: [...atHead, ...(own ? [own.pullOut] : [])] };
  });
  let way: Way | undefined;
  let chosen = all[0]?.window.name ?? "";
  const which = radioGroup({
    name: word("panel.lists"),
    options: windows.map(({ name, title, help }) => ({ value: name, words: title, help })),
    now: chosen,
    look: "small",
    choose(name) {
      chosen = name;
      showChosen();
    },
  });
  const node = make("div", { class: "lists" }, which.node);
  for (const [at, stop] of which.node.querySelectorAll<HTMLElement>("[role=radio]").entries()) {
    const { letter } = windows[at] ?? {};
    if (letter !== undefined) {
      stop.dataset.letter = letter;
    }
  }

  function showChosen(): void {
    const inside = all.filter(
      ({ window, own }) => !isAway(window.node) && (own?.isInPanel() ?? true),
    );
    if (!inside.some(({ window }) => window.name === chosen)) {
      chosen = inside[0]?.window.name ?? "";
    }
    which.show(chosen);
    which.node.hidden = inside.length < 2;
    node.hidden = way !== undefined;
    for (const one of all) {
      const isInside = inside.includes(one);
      const isShown = way !== undefined || one.window.name === chosen;
      one.window.node.hidden = isInside && !isShown;
      for (const key of one.window.atHead ?? []) {
        key.hidden = !isShown;
      }
    }
  }
  function seatKeys(): void {
    for (const { keysOfPane, keys } of all) {
      (way ? keysOfPane : node).append(...keys);
    }
  }
  seatKeys();
  return {
    node,
    isOutside: (name: string): boolean =>
      all.some(({ window, own }) => window.name === name && own?.isInPanel() === false),
    isChosen: (name: string): boolean => name === chosen,
    choose(name: string): void {
      chosen = name;
      showChosen();
    },
    enter(): void {
      for (const { own } of all) {
        own?.enter();
      }
    },
    arrange(next: Way | undefined): void {
      way = next;
      seatKeys();
      showChosen();
    },
    show(view: View): void {
      for (const { own } of all) {
        own?.show(view);
      }
      showChosen();
    },
    stop(): void {
      for (const { own } of all) {
        own?.stop();
      }
    },
  };
}
