import { make, say, unitOf } from "@melodic-software/design-system";

import { corners, type Place, sides } from "../../core/docking.ts";
import { type Corner, freeCorner } from "../../core/free-corner.ts";
import { hasNewReply } from "../../core/new-reply.ts";
import type { Box } from "../../core/shapes.ts";
import { type Way, wayOfZones } from "../../core/zones.ts";
import { isAway, openControls } from "../controls.ts";
import { openDock } from "../dock/dock.ts";
import { placeKey } from "../dock/place-key.ts";
import { quietKey } from "../keys.ts";
import type { Contribution, PanelPart, PanelWindow, SmallForm, View } from "../slice.ts";
import { word } from "../strings.ts";
import { boxOf } from "../surface/box-of.ts";
import { openZones, type ZoneOffer } from "../zones/zones.ts";
import { type Lettered, openLetters } from "./letters.ts";
import { openLists } from "./lists.ts";
import { offeredTools } from "./offered-tools.ts";
import type { Home, KeepPlacement } from "./own-window.ts";
import { openTabTitle } from "./tab-title.ts";
import { toolRow } from "./tool-row.ts";
import { windowKeys } from "./window-keys.ts";

const name = "panel";
const places: readonly Place[] = [...corners, ...sides, "loose"];
const offers = (): readonly Place[] => places;

interface Around {
  readonly root: ShadowRoot;
  readonly keepPlacement: KeepPlacement;
  readonly conversation: ZoneOffer;
  readonly closeConversation: () => void;
}

export function openPanel(
  parts: readonly Contribution[],
  { root, keepPlacement, conversation, closeConversation }: Around,
) {
  let isHeldOpen = false;
  let newReplies = 0;
  const tabTitle = openTabTitle();
  let small: SmallForm | undefined;
  const windows = parts.filter((part) => part.place === "window");
  const { keys, openWindow, showOffered } = windowKeys(
    windows.filter(({ atFirst }) => atFirst === "closed"),
    (isOpen) => standUnfolded(isOpen),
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
  const foldable = make("div", { class: "foldable", tabindex: -1 }, ...nodesAt("body", "window"));
  const row = toolRow(nodesAt("tools"));
  const offered = offeredTools(parts.filter(isTools));
  const tools = make("footer", {}, row.node, ...nodesAt("footer"));
  const windowKeysRow = make("div", { class: "keys" }, ...keys, place.key, fold);
  const header = make("header", {}, handle, windowKeysRow);
  const trouble = make("p", { class: "trouble", role: "alert" });
  const smallHeader = make("div", { class: "small-header" }, ...nodesAt("title"));
  const node = make(
    "section",
    {
      class: "desk panel takes-hands",
      role: "region",
      "aria-label": word("panel.title"),
      "aria-description": word("panel.keys"),
    },
    header,
    trouble,
    make("div", { class: "front" }, ...nodesAt("front")),
    foldable,
    tools,
  );
  function nameKeys(isFolded: boolean): void {
    const hasNews = isFolded && newReplies > 0;
    fold.ariaExpanded = String(!isFolded);
    fold.ariaLabel = word(isFolded ? "panel.unfold" : "panel.fold");
    fold.title = hasNews ? word("panel.newReplies", { count: newReplies }) : fold.ariaLabel;
    fold.classList.toggle("has-news", hasNews);
  }
  function countReplies({ comments, seen }: View): void {
    newReplies = [...comments.values()].filter((one) => hasNewReply(one, seen)).length;
    nameKeys(dock.isFolded());
    tabTitle.count(newReplies);
  }
  const dock = openDock({
    node,
    handle,
    offers,
    start: "bottom-right",
    keep: (change) => keepPlacement(name, change),
    dressed({ place: at, isFolded, isAtFoot }) {
      nameKeys(isFolded);
      foldable.hidden = isFolded;
      place.show(at);
      if (isAtFoot === (foldable.previousElementSibling === tools)) {
        foldable[isAtFoot ? "after" : "before"](tools);
      }
    },
  });
  const openAtFirst = windows.filter(({ atFirst }) => atFirst === "open");
  const [first, ...others] = openAtFirst.map(({ name, title, share = 16 }) => ({
    name,
    title,
    share,
  }));
  const zones = openZones([...(first ? [first] : []), conversation, ...others], {
    keepPlacement,
    keepOrder: (names) => keepPlacement(name, { zones: [...names] }),
  });
  let way: Way | undefined;
  const home: Home = { root, zoneOf: zones.zoneOf, at: dock.at, box: () => boxOf(node) };
  const lists = openLists(openAtFirst, { home, keepPlacement });
  const controls = openControls(root);
  foldable.prepend(...nodesAt("first"), lists.node, zones.node);

  const standUnfolded = (isWindowOpen: boolean): void =>
    dock.unfoldForNow(isHeldOpen || isWindowOpen || small === "open");
  const isWindowOpen = (): boolean =>
    windows.some(({ atFirst, node: content }) => atFirst === "closed" && !content.hidden);
  const isCovered = (): boolean => (isHeldOpen && way === undefined) || isWindowOpen();
  const isShown = (list: string): boolean =>
    !(dock.isFolded() || isCovered()) &&
    (way === undefined ? lists.isChosen(list) : zones.zoneOf(list).isOpen());
  function showList(list: string): void {
    openWindow();
    if (isHeldOpen && way === undefined) {
      closeConversation();
    }
    dock.fold(false);
    lists.choose(list);
    const zone = zones.zoneOf(list);
    if (!zone.isOpen()) {
      zone.setFolded(false);
      zone.keep({ isFolded: false });
    }
  }
  function toggleList({ name: list, node: content }: PanelWindow): void {
    if (small || isAway(content) || lists.isOutside(list)) {
      return;
    }
    if (isShown(list)) {
      dock.fold(true);
    } else {
      showList(list);
    }
    if (!root.activeElement?.checkVisibility()) {
      node.focus();
    }
  }
  const ofTools = [...tools.querySelectorAll<HTMLElement>("[data-letter]")].map(
    (key): Lettered => [key.dataset.letter ?? "", () => isAway(key) || key.click()],
  );
  const ofLists = windows.flatMap((window): Lettered[] =>
    window.letter === undefined ? [] : [[window.letter, () => toggleList(window)]],
  );
  const letters = openLetters(root, [...ofTools, ...ofLists]);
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
      smallHeader.remove();
    } else {
      node.dataset.small = next;
      if (smallHeader.parentNode !== foldable) {
        smallHeader.append(windowKeysRow);
        foldable.prepend(smallHeader);
      }
      if (next === "closed" && isWindowOpen()) {
        openWindow();
      }
    }
    arrange();
    if (hadFocus && !root.activeElement?.checkVisibility()) {
      node.focus();
    }
  }
  function count(): void {
    for (const window of openAtFirst) {
      if (window.count) {
        zones.zoneOf(window.name).count(window.count());
      }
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
        standUnfolded(isWindowOpen());
      }
    },
    openWindow,
    tellTrouble: (words: string): void => say(trouble, words),
    unfold: (): void => dock.unfoldForNow(true),
    standSmall,
    offerTools: offered.offer,
    foldForNow: dock.foldForNow,
    startAt(corner: Corner, clear: Box | undefined): void {
      const { innerWidth: width, innerHeight: height } = globalThis;
      const size = { width: node.offsetWidth, height: height / 2 };
      dock.startAt(freeCorner(corner, clear, { size, room: { width, height } }));
    },
    form: dock.form,
    resizeBy: dock.resizeBy,
    count,
    stop(): void {
      newSize.disconnect();
      lists.stop();
      dock.stop();
      tabTitle.stop();
    },
    focus: () => node.focus(),
    focusTools: () => row.focus() || node.focus(),
    show(view: View, isAside: boolean): void {
      dock.show(view.settings.windows[name]);
      dock.stepAside(isAside);
      showOffered();
      for (const part of parts) {
        part.show(view);
      }
      controls.show(view.settings.now);
      count();
      countReplies(view);
      lists.show(view);
      zones.show(view.settings.windows, view.settings.windows[name]?.zones);
      arrange();
      offered.show(view.tool);
      row.show();
      letters.show(view.settings.now.letters);
    },
  };
}
