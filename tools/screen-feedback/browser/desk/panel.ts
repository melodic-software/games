import { make, setLatched } from "@melodic-software/design-system";

import type { WindowPlacement } from "../../core/generated/feedback-settings.ts";
import { openDock } from "../dock/dock.ts";
import { placeKey } from "../dock/place-key.ts";
import { quietKey } from "../keys.ts";
import type { Contribution, PanelWindow, View } from "../slice.ts";
import { word } from "../strings.ts";

const name = "panel";

export function openPanel(
  parts: readonly Contribution[],
  keepPlacement: (window: string, change: WindowPlacement) => void,
) {
  const windows = parts.filter((part) => part.place === "window");
  const keys = new Map<Contribution, HTMLButtonElement>(
    windows.flatMap((one) => (one.atFirst === "closed" ? [[one, keyOf(one)]] : [])),
  );
  const at = (...places: readonly Contribution["place"][]): Contribution[] =>
    parts.filter(({ place }) => places.includes(place));
  const nodesAt = (...places: readonly Contribution["place"][]): HTMLElement[] =>
    at(...places).map(({ node }) => node);
  const fold = quietKey({ words: "", icon: "down", name: word("panel.fold") }, () =>
    dock.fold(!dock.isFolded()),
  );
  const place = placeKey({ at: () => dock.at(), goTo: (next) => dock.goTo(next) });
  const handle = make(
    "div",
    { class: "name grip", title: word("panel.move") },
    make("h2", { class: "title unseen" }, word("panel.title")),
    ...nodesAt("header"),
  );
  const foldable = make("div", { class: "foldable" }, ...nodesAt("body", "window"));
  const tools = make(
    "footer",
    {},
    make(
      "div",
      { class: "tools", role: "group", "aria-label": word("panel.tools") },
      ...nodesAt("tools"),
    ),
    ...nodesAt("footer"),
  );
  const node = make(
    "section",
    {
      class: "desk panel takes-hands",
      role: "region",
      "aria-label": word("panel.title"),
      "aria-description": word("panel.keys"),
    },
    make("header", {}, handle, make("div", { class: "keys" }, ...keys.values(), place.key, fold)),
    foldable,
    tools,
  );
  function keyOf(one: PanelWindow): HTMLButtonElement {
    const { name, icon, title, help, node: inside } = one;
    const key = quietKey({ words: "", icon, name: title, help, class: "opens-window" }, () =>
      openWindow(inside.hidden ? name : undefined),
    );
    inside.hidden = true;
    inside.classList.add("behind-key");
    for (const part of [key, inside]) {
      part.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !inside.hidden) {
          event.stopPropagation();
          openWindow();
          key.focus();
        }
      });
    }
    return key;
  }
  function openWindow(name?: string): void {
    dock.unfoldForNow(name !== undefined);
    for (const one of windows) {
      const key = keys.get(one);
      if (!key) {
        continue;
      }
      const [wasOpen, isOpen] = [!one.node.hidden, one.name === name];
      one.node.hidden = !isOpen;
      if (isOpen !== wasOpen) {
        setLatched(key, isOpen);
      }
      if (isOpen && !wasOpen) {
        one.opened?.();
      }
      if (isOpen) {
        key.focus();
      }
    }
  }
  function nameKeys(isFolded: boolean): void {
    fold.ariaExpanded = String(!isFolded);
    fold.ariaLabel = word(isFolded ? "panel.unfold" : "panel.fold");
    fold.title = fold.ariaLabel;
  }
  const dock = openDock({
    node,
    handle,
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
    signs: dock.signs,
    openWindow,
    unfold: (): void => dock.unfoldForNow(true),
    startAt: dock.startAt,
    stop: dock.stop,
    focus: () => node.focus(),
    show(view: View): void {
      dock.show(view.settings.windows[name]);
      dock.stepAside(view.tool !== undefined);
      for (const part of parts) {
        part.show(view);
      }
    },
  };
}
