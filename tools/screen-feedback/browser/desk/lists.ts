import { lever, make } from "@melodic-software/design-system";

import type { PanelWindow, View } from "../slice.ts";
import { word } from "../strings.ts";
import { type Home, type KeepPlacement, ownWindow } from "./own-window.ts";

interface Around {
  readonly home: Home;
  readonly keepPlacement: KeepPlacement;
}

export function openLists(windows: readonly PanelWindow[], { home, keepPlacement }: Around) {
  const all = windows.map((window) => {
    const { name, node, head } = window;
    const own = head && ownWindow({ name, node, handle: head.handle, home, keepPlacement });
    head?.keys.append(...(own?.keys ?? []));
    return { window, own };
  });
  let chosen = all[0]?.window.name ?? "";
  const which = lever({
    name: word("panel.lists"),
    options: windows.map(({ name, title, help }) => ({ value: name, words: title, help })),
    now: chosen,
    look: "small",
    choose(name) {
      chosen = name;
      showChosen();
    },
  });
  const pullOuts = all.flatMap(({ own }) => own?.pullOut ?? []);
  const node = make("div", { class: "lists" }, which.node, ...pullOuts);

  function showChosen(): void {
    const inside = all.filter(({ own }) => own?.isInPanel() ?? true);
    if (!inside.some(({ window }) => window.name === chosen)) {
      chosen = inside[0]?.window.name ?? "";
    }
    which.show(chosen);
    node.hidden = inside.length < 2;
    for (const { window, own } of all) {
      const isInside = inside.some((one) => one.window === window);
      window.node.hidden = isInside && window.name !== chosen;
      own?.pullOut.toggleAttribute("hidden", !isInside || window.name !== chosen);
    }
  }
  return {
    node,
    enter(): void {
      for (const { own } of all) {
        own?.enter();
      }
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
