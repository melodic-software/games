import { make, unitOf } from "@melodic-software/design-system";

import { corners, type Place, sides } from "../../core/docking.ts";
import { hasNewReply } from "../../core/new-reply.ts";
import { type Way, wayOfZones } from "../../core/zones.ts";
import { openDock } from "../dock/dock.ts";
import { placeKey } from "../dock/place-key.ts";
import { quietKey } from "../keys.ts";
import type { Contribution, PanelWindow, View } from "../slice.ts";
import { word } from "../strings.ts";
import { openZones } from "../zones/zones.ts";
import { type Lettered, openLetters } from "./letters.ts";
import { openLists } from "./lists.ts";
import type { Home, KeepPlacement } from "./own-window.ts";
import { openTabTitle } from "./tab-title.ts";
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

interface Around {
  readonly root: ShadowRoot;
  readonly keepPlacement: KeepPlacement;
  readonly closeConversation: () => void;
}

export function openPanel(
  parts: readonly Contribution[],
  { root, keepPlacement, closeConversation }: Around,
) {
  let isHeldOpen = false;
  let newReplies = 0;
  const tabTitle = openTabTitle();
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
  const foldable = make("div", { class: "foldable", tabindex: -1 }, ...nodesAt("body", "window"));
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
  const [first, ...others] = windows
    .filter(({ atFirst }) => atFirst === "open")
    .map(({ name, title, share = 16 }) => ({ name, title, share }));
  const zones = openZones([...(first ? [first] : []), conversation, ...others], {
    keepPlacement,
    keepOrder: (names) => keepPlacement(name, { zones: [...names] }),
  });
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
  foldable.prepend(lists.node, zones.node);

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
  function toggleList({ name: list }: PanelWindow): void {
    if (lists.isOutside(list)) {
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
    (key): Lettered => [key.dataset.letter ?? "", () => key.click()],
  );
  const ofLists = windows.flatMap((window): Lettered[] =>
    window.letter === undefined ? [] : [[window.letter, () => toggleList(window)]],
  );
  const letters = openLetters(root, [...ofTools, ...ofLists]);
  function arrange(): void {
    const room = { width: node.offsetWidth, height: node.offsetHeight };
    const next = dock.isFolded() ? way : wayOfZones(dock.form(), room, unitOf(node));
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
        dock.unfoldForNow(isHeld || isWindowOpen());
      }
    },
    openWindow,
    unfold: (): void => dock.unfoldForNow(true),
    startAt: dock.startAt,
    form: dock.form,
    resizeBy: dock.resizeBy,
    countComments: (count: number): void => zones.zoneOf("comments").count(count),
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
      for (const part of parts) {
        part.show(view);
      }
      countReplies(view);
      lists.show(view);
      zones.show(view.settings.windows, view.settings.windows[name]?.zones);
      arrange();
      row.show();
      letters.show(view.settings.now.letters);
    },
  };
}
