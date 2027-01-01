import { lever, make } from "@melodic-software/design-system";

import type { Way } from "../../core/zones.ts";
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
    if (!head) {
      const zone = home.zoneOf(name);
      zone.node.append(make("header", {}, zone.fold, zone.heading), node);
    }
    return { window, own };
  });
  let way: Way | undefined;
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
  const node = make("div", { class: "lists" }, which.node);

  function showChosen(): void {
    const inside = all.filter(({ own }) => own?.isInPanel() ?? true);
    if (!inside.some(({ window }) => window.name === chosen)) {
      chosen = inside[0]?.window.name ?? "";
    }
    which.show(chosen);
    node.hidden = way !== undefined || inside.length < 2;
    for (const one of all) {
      const isInside = inside.includes(one);
      const isShown = way !== undefined || one.window.name === chosen;
      one.window.node.hidden = isInside && !isShown;
      one.own?.pullOut.toggleAttribute("hidden", !(isInside && isShown));
    }
  }
  function seatPullOuts(): void {
    for (const { window, own } of all) {
      if (own && window.head) {
        (way ? window.head.keys : node).append(own.pullOut);
      }
    }
  }
  seatPullOuts();
  return {
    node,
    enter(): void {
      for (const { own } of all) {
        own?.enter();
      }
    },
    arrange(next: Way | undefined): void {
      way = next;
      seatPullOuts();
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
