import { make, unitOf } from "@melodic-software/design-system";

import { corners, type Place, sides } from "../../core/docking.ts";
import { type Corner, freeCorner } from "../../core/free-corner.ts";
import { hasNewReply } from "../../core/new-reply.ts";
import type { Box } from "../../core/shapes.ts";
import { type Way, wayOfZones } from "../../core/zones.ts";
import { openDock } from "../dock/dock.ts";
import { placeKey } from "../dock/place-key.ts";
import { quietKey } from "../keys.ts";
import type { Contribution, PanelPart, SmallForm, View } from "../slice.ts";
import { word } from "../strings.ts";
import { openZones } from "../zones/zones.ts";
import { openLists } from "./lists.ts";
import { offeredTools } from "./offered-tools.ts";
import type { Home, KeepPlacement } from "./own-window.ts";
import { toolRow } from "./tool-row.ts";
import { windowKeys } from "./window-keys.ts";

const name = "panel";
const places: readonly Place[] = [...corners, ...sides, "loose"];
const offers = (): readonly Place[] => places;
const conversation = {
  name: "conversation",
  title: word("zones.conversation"),
  share: 52,
  unfoldsWithContent: true,
};

export function openPanel(
  parts: readonly Contribution[],
  { root, keepPlacement }: { readonly root: ShadowRoot; readonly keepPlacement: KeepPlacement },
) {
  let isHeldOpen = false;
  let newReplies = 0;
  let small: SmallForm | undefined;
  const windows = parts.filter((part) => part.place === "window");
  const { keys, openWindow, showOffered } = windowKeys(
    windows.filter(({ atFirst }) => atFirst === "closed"),
    (isOpen) => dock.unfoldForNow(isHeldOpen || isOpen),
  );
  const at = (...places: readonly Contribution["place"][]): Contribution[] =>
    parts.filter(({ place }) => places.includes(place));
  const nodesAt = (...places: readonly Contribution["place"][]): HTMLElement[] =>
    at(...places).map(({ node }) => node);
  const isTools = (part: Contribution): part is PanelPart => part.place === "tools";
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
  const offered = offeredTools(parts.filter(isTools));
  const tools = make("footer", {}, row.node, ...nodesAt("footer"));
  const windowKeysRow = make("div", { class: "keys" }, ...keys, place.key, fold);
  const header = make("header", {}, handle, windowKeysRow);
  const node = make(
    "section",
    {
      class: "desk panel takes-hands",
      role: "region",
      "aria-label": word("panel.title"),
      "aria-description": word("panel.keys"),
    },
    header,
    make("div", { class: "front" }, ...nodesAt("front")),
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
    newReplies = [...comments.values()].filter((one) => hasNewReply(one, seen)).length;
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
  const [first, ...others] = windows
    .filter(({ atFirst }) => atFirst === "open")
    .map(({ name, title, share = 16 }) => ({ name, title, share }));
  const zones = openZones([...(first ? [first] : []), conversation, ...others], keepPlacement);
  let way: Way | undefined;
  const home: Home = {
    root,
    zoneOf: zones.zoneOf,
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
  foldable.prepend(...nodesAt("first"), lists.node, zones.node);
  function wayNow(): Way | undefined {
    if (small) {
      return undefined;
    }
    const room = { width: node.offsetWidth, height: node.offsetHeight };
    return dock.isFolded() ? way : wayOfZones(dock.form(), room, unitOf(node));
  }
  function arrange(): void {
    const next = wayNow();
    if (next !== way) {
      way = next;
      if (next) {
        foldable.dataset.way = next;
      } else {
        delete foldable.dataset.way;
      }
      zones.arrange(next);
      lists.arrange(next);
    }
  }
  function standSmall(next: SmallForm | undefined): void {
    if (next === small) {
      return;
    }
    const hadFocus = node.contains(root.activeElement);
    small = next;
    fold.hidden = next !== undefined;
    if (next === undefined) {
      delete node.dataset.small;
      header.append(windowKeysRow);
    } else {
      node.dataset.small = next;
      if (windowKeysRow.parentNode !== foldable) {
        foldable.prepend(windowKeysRow);
      }
    }
    arrange();
    if (hadFocus && !root.activeElement?.checkVisibility()) {
      node.focus();
    }
  }
  const newSize = new ResizeObserver(arrange);
  return {
    node,
    home,
    enter(): void {
      root.append(node, dock.signs);
      lists.enter();
      newSize.observe(node);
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
    standSmall,
    offerTools: offered.offer,
    foldForNow: dock.foldForNow,
    startAt(corner: Corner, clear: Box | undefined): void {
      const { innerWidth: width, innerHeight: height } = globalThis;
      const size = { width: node.offsetWidth, height: height / 2 };
      dock.startAt(freeCorner(corner, clear, { size, room: { width, height } }));
    },
    countComments: (count: number): void => zones.zoneOf("comments").count(count),
    stop(): void {
      newSize.disconnect();
      lists.stop();
      dock.stop();
    },
    focus: () => node.focus(),
    show(view: View, isAside: boolean): void {
      dock.show(view.settings.windows[name]);
      dock.stepAside(isAside);
      showOffered();
      for (const part of parts) {
        part.show(view);
      }
      countReplies(view);
      lists.show(view);
      zones.show(view.settings.windows);
      arrange();
      offered.show(view.tool);
      row.show();
    },
  };
}
