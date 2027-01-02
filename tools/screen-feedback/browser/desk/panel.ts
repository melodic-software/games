import { icon, make, say, unitOf, watchSizes } from "@melodic-software/design-system";

import { corners, type Position, sides } from "../../core/docking.ts";
import { type Corner, freeCorner } from "../../core/free-corner.ts";
import { type Way, wayOfPanes } from "../../core/panes.ts";
import type { Box } from "../../core/shapes.ts";
import { hasUnreadReply } from "../../core/unread-reply.ts";
import { isAway, openControls } from "../controls.ts";
import { openCorners } from "../dock/corners.ts";
import { openDock } from "../dock/dock.ts";
import { positionKey } from "../dock/position-key.ts";
import { quietButton } from "../keys.ts";
import { openPanes, type PaneOffer } from "../panes/panes.ts";
import type { Contribution, PanelPart, PanelWindow, SmallForm, View } from "../slice.ts";
import { iconOfComment } from "../state-icons.ts";
import { word } from "../strings.ts";
import { openLists } from "./lists.ts";
import { offeredTools } from "./offered-tools.ts";
import type { Home, KeepPlacement } from "./own-window.ts";
import { openSingleKeyShortcuts, type SingleKeyShortcut } from "./single-key-shortcuts.ts";
import { openTabTitle } from "./tab-title.ts";
import { toolRow } from "./tool-row.ts";
import { windowKeys } from "./window-keys.ts";

const name = "panel";
const offers: readonly Position[] = [...corners, ...sides, "floating"];

interface Around {
  readonly root: ShadowRoot;
  readonly keepPlacement: KeepPlacement;
  readonly conversation: PaneOffer;
  readonly closeConversation: () => void;
  readonly isSending: () => boolean;
  readonly canCollapse: boolean;
}

export function openPanel(
  parts: readonly Contribution[],
  { root, keepPlacement, conversation, closeConversation, isSending, canCollapse }: Around,
) {
  let isHeldOpen = false;
  let unread = 0;
  const tabTitle = openTabTitle();
  let small: SmallForm | undefined;
  const windows = parts.filter((part) => part.place === "window");
  const { keys, openWindow, showOffered } = windowKeys(
    windows.filter(({ atFirst }) => atFirst === "closed"),
    (isOpen) => standExpanded(isOpen),
  );
  const at = (...places: readonly Contribution["place"][]): Contribution[] =>
    parts.filter(({ place }) => places.includes(place));
  const nodesAt = (...places: readonly Contribution["place"][]): HTMLElement[] =>
    at(...places).map(({ node }) => node);
  const isTools = (part: Contribution): part is PanelPart => part.place === "tools";
  const collapse = quietButton({ words: "", icon: "down", name: word("panel.collapse") }, () =>
    dock.collapse(!dock.isCollapsed()),
  );
  collapse.hidden = !canCollapse;
  const position = positionKey({
    at: () => dock.at(),
    goTo: (next) => dock.goTo(next),
    takenBy: (next) => dock.takenBy(next),
    offers,
  });
  const handle = make(
    "div",
    { class: "name grip", title: word("panel.move") },
    make("h2", { class: "title unseen" }, word("panel.title")),
    ...nodesAt("header"),
  );
  const collapsible = make(
    "div",
    { class: "collapsible", tabindex: -1 },
    ...nodesAt("body", "window"),
  );
  const row = toolRow(nodesAt("tools"));
  const offered = offeredTools(parts.filter(isTools));
  const tools = make("footer", {}, row.node, ...nodesAt("footer"));
  collapse.addEventListener("click", ({ detail: clicks }) => {
    if (clicks > 0 && dock.isCollapsed()) {
      collapse.blur();
    }
  });
  const windowKeysRow = make("div", { class: "keys" }, ...keys, position.key, collapse);
  const header = make("header", {}, handle, windowKeysRow);
  const trouble = make("p", { class: "trouble", role: "alert" });
  let toldAt: HTMLElement = trouble;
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
    collapsible,
    tools,
  );
  const signs = { collapse: icon("down"), sending: iconOfComment("sending") };
  function nameKeys(isCollapsed: boolean): void {
    const hasUnread = isCollapsed && unread > 0;
    const isOnItsWay = isCollapsed && isSending();
    const name = word(isCollapsed ? "panel.expand" : "panel.collapse");
    const about = hasUnread ? word("panel.unread", { count: unread }) : name;
    collapse.ariaExpanded = String(!isCollapsed);
    collapse.ariaLabel = name;
    collapse.title = isOnItsWay ? word("status.sending") : about;
    const sign = isOnItsWay ? signs.sending : signs.collapse;
    if (!collapse.contains(sign)) {
      collapse.replaceChildren(sign);
    }
    collapse.classList.toggle("has-unread", hasUnread);
  }
  function countUnread({ comments, lastRead }: View): void {
    unread = [...comments.values()].filter((one) => hasUnreadReply(one, lastRead)).length;
    nameKeys(dock.isCollapsed());
    tabTitle.count(unread);
  }
  const openAtFirst = windows.filter(({ atFirst }) => atFirst === "open");
  const cornersInUse = openCorners([
    name,
    conversation.name,
    ...openAtFirst.map((window) => window.name),
  ]);
  const dock = openDock({
    name,
    title: word("dock.ofPanel"),
    node,
    handle,
    corners: cornersInUse,
    offers,
    start: "bottom-right",
    keep: (change) => keepPlacement(name, change),
    dressed({ position: at, isCollapsed, isAtFoot }) {
      nameKeys(isCollapsed);
      collapsible.hidden = isCollapsed;
      position.show(at);
      if (isAtFoot === (collapsible.previousElementSibling === tools)) {
        collapsible[isAtFoot ? "after" : "before"](tools);
      }
    },
  });
  const [first, ...others] = openAtFirst.map(({ name, title, size = 16 }) => ({
    name,
    title,
    size,
  }));
  const panes = openPanes([...(first ? [first] : []), conversation, ...others], {
    keepPlacement,
    keepOrder: (names) => keepPlacement(name, { panes: [...names] }),
  });
  let way: Way | undefined;
  const home: Home = { root, node, corners: cornersInUse, paneOf: panes.paneOf, at: dock.at };
  const lists = openLists(openAtFirst, { home, keepPlacement });
  const controls = openControls(root);
  collapsible.prepend(...nodesAt("first"), lists.node, panes.node);

  const showsRest = (): boolean => small === "open" || small === "field";
  const standExpanded = (isWindowOpen: boolean): void =>
    dock.expandForNow(isHeldOpen || isWindowOpen || showsRest());
  const isWindowOpen = (): boolean =>
    windows.some(({ atFirst, node: content }) => atFirst === "closed" && !content.hidden);
  const isCovered = (): boolean => (isHeldOpen && way === undefined) || isWindowOpen();
  const isShown = (list: string): boolean =>
    !(dock.isCollapsed() || isCovered()) &&
    (way === undefined ? lists.isChosen(list) : panes.paneOf(list).isOpen());
  function showList(list: string): void {
    openWindow();
    if (isHeldOpen && way === undefined) {
      closeConversation();
    }
    dock.collapse(false);
    lists.choose(list);
    const pane = panes.paneOf(list);
    if (!pane.isOpen()) {
      pane.setCollapsed(false);
      pane.keep({ isCollapsed: false });
    }
  }
  function toggleList({ name: list, node: content }: PanelWindow): void {
    if (small || isAway(content) || lists.isOutside(list)) {
      return;
    }
    if (isShown(list)) {
      dock.collapse(true);
    } else {
      showList(list);
    }
    if (!root.activeElement?.checkVisibility()) {
      node.focus();
    }
  }
  const ofTools = [...tools.querySelectorAll<HTMLElement>("[data-letter]")].map(
    (key): SingleKeyShortcut => [key.dataset.letter ?? "", () => isAway(key) || key.click()],
  );
  const ofLists = windows.flatMap((window): SingleKeyShortcut[] =>
    window.letter === undefined ? [] : [[window.letter, () => toggleList(window)]],
  );
  const shortcuts = openSingleKeyShortcuts(root, [...ofTools, ...ofLists]);
  function wayNow(): Way | undefined {
    if (small) {
      return undefined;
    }
    const room = { width: node.offsetWidth, height: node.offsetHeight };
    return dock.isCollapsed() ? way : wayOfPanes(dock.form(), room, unitOf(node));
  }
  function arrange(): void {
    const next = wayNow();
    if (next !== way) {
      way = next;
      if (next) {
        collapsible.dataset.way = next;
      } else {
        delete collapsible.dataset.way;
      }
      panes.arrange(next);
      lists.arrange(next);
    }
  }
  function placeWindowKeys(isSmall: boolean): void {
    if (!isSmall) {
      header.append(windowKeysRow);
      smallHeader.remove();
    } else if (smallHeader.parentNode !== collapsible) {
      smallHeader.append(windowKeysRow);
      collapsible.prepend(smallHeader);
    }
  }
  function standSmall(next: SmallForm | undefined): void {
    if (next === small) {
      return;
    }
    const hadFocus = node.contains(root.activeElement);
    small = next;
    collapse.hidden = !canCollapse || next !== undefined;
    if (next === undefined) {
      delete node.dataset.small;
    } else {
      node.dataset.small = next;
    }
    placeWindowKeys(next !== undefined);
    if (next && next !== "open" && isWindowOpen()) {
      openWindow();
    }
    if (showsRest()) {
      standExpanded(isWindowOpen());
    }
    arrange();
    if (hadFocus && !root.activeElement?.checkVisibility()) {
      node.focus();
    }
  }
  function count(): void {
    for (const window of openAtFirst) {
      if (window.count) {
        panes.paneOf(window.name).count(window.count());
      }
    }
  }
  const newSize = watchSizes(arrange);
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
        standExpanded(isWindowOpen());
      }
    },
    openWindow,
    tellTrouble(words: string, at: HTMLElement = trouble): void {
      if (toldAt !== at) {
        say(toldAt, "");
      }
      toldAt = at;
      say(at, words);
    },
    expand: (): void => dock.expandForNow(true),
    standSmall,
    offerTools: offered.offer,
    collapseForNow: dock.collapseForNow,
    startAt(corner: Corner, clear: Box | undefined): void {
      const { innerWidth: width, innerHeight: height } = globalThis;
      const size = { width: node.offsetWidth, height: height / 2 };
      dock.startAt(freeCorner(corner, clear, { size, room: { width, height } }), clear);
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
      if (showsRest() && !isAside) {
        standExpanded(isWindowOpen());
      }
      showOffered();
      for (const part of parts) {
        part.show(view);
      }
      controls.show(view.settings.now);
      count();
      countUnread(view);
      lists.show(view);
      panes.show(view.settings.windows, view.settings.windows[name]?.panes);
      arrange();
      offered.show(view.tool);
      row.show();
      shortcuts.show(view.settings.now.singleKeyShortcuts);
    },
  };
}
