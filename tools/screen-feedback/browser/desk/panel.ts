import { make } from "@melodic-software/design-system";

import { corners, type Place, sides } from "../../core/docking.ts";
import { hasNewReply } from "../../core/new-reply.ts";
import { openDock } from "../dock/dock.ts";
import { placeKey } from "../dock/place-key.ts";
import { quietKey } from "../keys.ts";
import type { Contribution, View } from "../slice.ts";
import { word } from "../strings.ts";
import { openLists } from "./lists.ts";
import type { Home, KeepPlacement } from "./own-window.ts";
import { toolRow } from "./tool-row.ts";
import { windowKeys } from "./window-keys.ts";

const name = "panel";
const places: readonly Place[] = [...corners, ...sides, "loose"];
const offers = (): readonly Place[] => places;

export function openPanel(
  parts: readonly Contribution[],
  { root, keepPlacement }: { readonly root: ShadowRoot; readonly keepPlacement: KeepPlacement },
) {
  let isHeldOpen = false;
  let newReplies = 0;
  const windows = parts.filter((part) => part.place === "window");
  const { keys, openWindow } = windowKeys(
    windows.filter(({ atFirst }) => atFirst === "closed"),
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
    const hasNews = isFolded && newReplies > 0;
    fold.ariaExpanded = String(!isFolded);
    fold.ariaLabel = word(isFolded ? "panel.unfold" : "panel.fold");
    fold.title = hasNews
      ? `${fold.ariaLabel}\n${word("panel.newReplies", { count: newReplies })}`
      : fold.ariaLabel;
    fold.classList.toggle("has-news", hasNews);
  }
  function countReplies({ comments, seen }: View): void {
    newReplies = [...comments.values()].filter(
      (one) => !one.hasLeft && hasNewReply(one, seen),
    ).length;
    nameKeys(dock.isFolded());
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
  const home: Home = {
    root,
    seat: foldable,
    at: dock.at,
    box() {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    },
  };
  const lists = openLists(
    windows.filter(({ atFirst }) => atFirst === "open"),
    { home, keepPlacement },
  );
  foldable.prepend(lists.node);
  return {
    node,
    home,
    enter(): void {
      root.append(node, dock.signs);
      lists.enter();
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
    stop(): void {
      lists.stop();
      dock.stop();
    },
    focus: () => node.focus(),
    show(view: View, isAside: boolean): void {
      dock.show(view.settings.windows[name]);
      dock.stepAside(isAside);
      for (const part of parts) {
        part.show(view);
      }
      countReplies(view);
      lists.show(view);
      row.show();
    },
  };
}
