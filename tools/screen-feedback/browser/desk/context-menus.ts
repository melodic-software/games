import {
  focusedNow,
  hearContextMenus,
  type MenuRow,
  make,
  openMenu,
  type PointInWindow,
} from "@melodic-software/design-system";

import type { ContextActions, View } from "../slice.ts";

const pageKind = "page";
const sections: readonly ContextActions["section"][] = ["open", "change", "remove"];

export type MarksAt = (point: PointInWindow) => readonly MenuRow[];
interface Given {
  readonly root: ShadowRoot;
  readonly parts: readonly ContextActions[];
  readonly marksAt: MarksAt;
  readonly view: () => View | undefined;
  readonly signal: AbortSignal;
}

export function openContextMenus({ root, parts, marksAt, view, signal }: Given) {
  const pagePlace = make("span", { hidden: true });
  root.append(pagePlace);
  let close = (): void => undefined;
  let menu: Element | null = null;
  let focusBefore: HTMLElement | undefined;

  function open(beside: HTMLElement, rowsBefore: readonly MenuRow[], at?: PointInWindow): boolean {
    const now = view();
    const { contextMenu: about = pageKind, contextId: id = "" } = beside.dataset;
    const own = sections.flatMap((section) =>
      parts.filter((part) => part.about.includes(about) && part.section === section),
    );
    const box = at ? new DOMRect(at.x, at.y) : beside.getBoundingClientRect();
    const anchor = { getBoundingClientRect: () => box };
    const rows = now
      ? [...rowsBefore, ...own.flatMap((part) => part.actionsOn(id, now, anchor))]
      : [];
    if (!now || rows.length === 0) {
      return false;
    }
    const name = own.map((part) => part.nameOf?.(id, now)).find(Boolean) ?? "";
    focusBefore = focusedNow(root);
    close = openMenu(keyOf(beside), name, rows, { at });
    menu = root.querySelector("[role=menu]");
    return true;
  }
  function keyOf(thing: HTMLElement): HTMLElement {
    const { activeElement } = root;
    const focused = activeElement instanceof HTMLElement && thing.contains(activeElement);
    return focused ? activeElement : (thing.querySelector("button") ?? thing);
  }
  const stopLongPress = hearContextMenus({
    root,
    signal,
    open: (thing, at) => open(thing, [], at),
  });
  signal.addEventListener("abort", stopLongPress);
  return {
    openAt(point: PointInWindow): void {
      const thing = root
        .elementFromPoint(point.x, point.y)
        ?.closest<HTMLElement>("[data-context-menu]");
      if (thing) {
        open(thing, [], point);
      } else {
        open(pagePlace, marksAt(point), point);
      }
    },
    closes(): boolean {
      const isOpen = menu?.isConnected === true;
      if (isOpen) {
        close();
        focusBefore?.focus({ preventScroll: true });
      }
      return isOpen;
    },
  };
}
