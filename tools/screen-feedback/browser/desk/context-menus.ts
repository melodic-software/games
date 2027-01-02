import {
  focusedNow,
  hearContextMenus,
  type MenuRow,
  make,
  openMenu,
  type PointInWindow,
} from "@melodic-software/design-system";

import { type ContextThing, thingOf } from "../context-menu-of.ts";
import { rowsFor } from "../rows-for.ts";
import type { ContextAction, View } from "../slice.ts";

export interface OnPage {
  /** What the tools to mark with offer at a point of the page. */
  rowsAt(point: PointInWindow): readonly MenuRow[];
  /** The marks at a point, also where no number stands. The likeliest one is the first. */
  thingsAt(point: PointInWindow): readonly ContextThing[];
}
interface Given {
  readonly root: ShadowRoot;
  readonly actions: () => readonly ContextAction[];
  readonly onPage: OnPage;
  readonly view: () => View | undefined;
  readonly signal: AbortSignal;
}

export function openContextMenus({ root, actions, onPage, view, signal }: Given) {
  const pagePlace = make("span", { hidden: true });
  root.append(pagePlace);
  let close = (): void => undefined;
  let menu: Element | null = null;
  let focusBefore: HTMLElement | undefined;

  let findAgain = (): HTMLElement | undefined => undefined;

  function giveFocusBack(): void {
    const before = focusBefore?.isConnected ? focusBefore : findAgain();
    before?.focus({ preventScroll: true });
  }
  function keyOfThing({ about, id }: ContextThing): HTMLElement | undefined {
    const place = `[data-context-menu="${about}"][data-context-id="${CSS.escape(id)}"]`;
    const element = root.querySelector<HTMLElement>(place);
    return element ? keyOf(element) : undefined;
  }
  function open(thing: ContextThing, beside: HTMLElement, at?: PointInWindow): boolean {
    const now = view();
    if (!now) {
      return false;
    }
    const box = at ? new DOMRect(at.x, at.y) : beside.getBoundingClientRect();
    const anchor = { getBoundingClientRect: () => box };
    const rows = [
      ...(at && thing.about === "page" ? onPage.rowsAt(at) : []),
      ...rowsFor(actions(), thing, now, anchor),
    ];
    if (rows.length === 0) {
      return false;
    }
    const names = actions().map(
      (one) => one.about.includes(thing.about) && one.nameOf?.(thing, now),
    );
    focusBefore = focusedNow(root);
    findAgain = () => keyOfThing(thing);
    const withFocus = rows.map((row) => ({
      ...row,
      choose(): void {
        giveFocusBack();
        row.choose();
      },
    }));
    close = openMenu(beside, names.find(Boolean) || "", withFocus, { at, findAgain });
    menu = root.querySelector("[role=menu]");
    return true;
  }
  function withOthers(thing: ContextThing, marks: readonly ContextThing[]): ContextThing {
    const others = new Set(marks.map(({ id }) => id).filter((id) => id !== thing.id));
    return { ...thing, others: [...others] };
  }
  function openOn(element: HTMLElement, at?: PointInWindow): boolean {
    return open(withOthers(thingOf(element), at ? onPage.thingsAt(at) : []), keyOf(element), at);
  }
  function keyOf(element: HTMLElement): HTMLElement {
    const { activeElement } = root;
    const focused = activeElement instanceof HTMLElement && element.contains(activeElement);
    return focused ? activeElement : (element.querySelector("button") ?? element);
  }
  const stopLongPress = hearContextMenus({ root, signal, open: openOn });
  signal.addEventListener("abort", stopLongPress);
  return {
    isOnThing: (point: PointInWindow): boolean => onPage.thingsAt(point).length > 0,
    openAt(point: PointInWindow): void {
      const element = root
        .elementFromPoint(point.x, point.y)
        ?.closest<HTMLElement>("[data-context-menu]");
      if (element) {
        openOn(element, point);
        return;
      }
      const marks = onPage.thingsAt(point);
      const [first = { about: "page", id: "" } as const] = marks;
      open(withOthers(first, marks), pagePlace, point);
    },
    closes(): boolean {
      const isOpen = menu?.isConnected === true;
      if (isOpen) {
        close();
        giveFocusBack();
      }
      return isOpen;
    },
  };
}
