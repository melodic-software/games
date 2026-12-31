import { make } from "@melodic-software/design-system";

import { corners, type Place, sides } from "../../core/docking.ts";
import type { Box } from "../../core/shapes.ts";
import { openDock } from "../dock/dock.ts";
import { placeKey } from "../dock/place-key.ts";
import { quietKey } from "../keys.ts";
import type { Contribution, View } from "../slice.ts";
import { word } from "../strings.ts";
import type { KeepPlacement } from "./own-window.ts";
import { toolRow } from "./tool-row.ts";
import { windowKeys } from "./window-keys.ts";

const name = "panel";
const places: readonly Place[] = [...corners, ...sides, "loose"];
const offers = (): readonly Place[] => places;

export function openPanel(parts: readonly Contribution[], keepPlacement: KeepPlacement) {
  let isHeldOpen = false;
  const { keys, openWindow } = windowKeys(
    parts.filter((part) => part.place === "window"),
    (isOpen) => dock.unfoldForNow(isHeldOpen || isOpen),
  );
  const at = (...places: readonly Contribution["place"][]): Contribution[] =>
    parts.filter(({ place }) => places.includes(place));
  const nodesAt = (...places: readonly Contribution["place"][]): HTMLElement[] =>
    at(...places).map(({ node }) => node);
  const fold = quietKey({ words: "", icon: "down", name: word("panel.fold") }, () =>
    dock.fold(!dock.isFolded()),
  );
  const place = placeKey({ at: () => dock.at(), goTo: (next) => dock.goTo(next), offers });
  const handle = make(
    "div",
    { class: "name grip", title: word("panel.move") },
    make("h2", { class: "title unseen" }, word("panel.title")),
    ...nodesAt("header"),
  );
  const foldable = make("div", { class: "foldable" }, ...nodesAt("body", "window"));
  const row = toolRow(nodesAt("tools"));
  const tools = make("footer", {}, row.node, ...nodesAt("footer"));
  const node = make(
    "section",
    {
      class: "desk panel takes-hands",
      role: "region",
      "aria-label": word("panel.title"),
      "aria-description": word("panel.keys"),
    },
    make("header", {}, handle, make("div", { class: "keys" }, ...keys, place.key, fold)),
    foldable,
    tools,
  );
  function nameKeys(isFolded: boolean): void {
    fold.ariaExpanded = String(!isFolded);
    fold.ariaLabel = word(isFolded ? "panel.unfold" : "panel.fold");
    fold.title = fold.ariaLabel;
  }
  const dock = openDock({
    node,
    handle,
    offers,
    start: "bottom-right",
    keep: (change) => keepPlacement(name, change),
    dressed({ place: at, isFolded, isAtFoot }) {
      nameKeys(isFolded);
      place.show(at);
      if (isAtFoot === (foldable.previousElementSibling === tools)) {
        foldable[isAtFoot ? "after" : "before"](tools);
      }
    },
  });
  return {
    node,
    seat: foldable,
    signs: dock.signs,
    at: dock.at,
    box(): Box {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    },
    holdOpen(isHeld: boolean): void {
      if (isHeld !== isHeldOpen) {
        isHeldOpen = isHeld;
        if (isHeld) {
          openWindow();
        }
        dock.unfoldForNow(isHeld);
      }
    },
    openWindow,
    unfold: (): void => dock.unfoldForNow(true),
    startAt: dock.startAt,
    stop: dock.stop,
    focus: () => node.focus(),
    show(view: View, isAside: boolean): void {
      dock.show(view.settings.windows[name]);
      dock.stepAside(isAside);
      for (const part of parts) {
        part.show(view);
      }
      row.show();
    },
  };
}
