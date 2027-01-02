import { make } from "../dom/element.ts";
import { focusedIn, focusedNow, rootOf } from "../dom/shadow-root.ts";
import { type PointInWindow, placeBesideButton } from "../placement/place-beside.ts";

export interface MenuRow {
  readonly words: string;
  /** What the row does, for its tooltip. */
  readonly help?: string;
  readonly note?: string;
  readonly isOn?: boolean;
  /** It can be reached and read, but not chosen. The note says why. */
  readonly isOff?: boolean;
  /** A line parts it from the rows above. */
  readonly isApart?: boolean;
  readonly choose: () => void;
}

export interface MenuOptions {
  readonly note?: string | undefined;
  /** The menu is about a thing, and no key that holds it open. */
  readonly context?: {
    readonly at?: PointInWindow | undefined;
    /** Finds the thing again where it was drawn anew while the menu was open. */
    readonly findAgain?: () => HTMLElement | undefined;
  };
}

const closings = new WeakMap<HTMLElement, () => void>();

function whereUnpressed(key: HTMLElement): readonly number[] {
  const { x, y } = key.getBoundingClientRect();
  const pressedBy = new DOMMatrixReadOnly(getComputedStyle(key).transform);
  return [x - pressedBy.e, y - pressedBy.f, innerWidth, innerHeight];
}

/**
 * A short list that opens beside the key that was pressed, and goes away by itself. The same key
 * pressed again closes it. A context menu opens anew instead, and leads the focus back to where it
 * was: a right-click on one thing does not end what somebody writes in another.
 */
export function openMenu(
  beside: HTMLElement,
  name: string,
  rows: readonly MenuRow[],
  { note, context }: MenuOptions = {},
): () => void {
  const closeAgain = closings.get(beside);
  if (closeAgain) {
    closeAgain();
    if (!context) {
      return closeAgain;
    }
  }
  const listening = new AbortController();
  const root = rootOf(beside);
  const focusBefore = focusedNow(root);
  const keyNow = (): HTMLElement =>
    beside.isConnected ? beside : (context?.findAgain?.() ?? beside);
  const tellOpen = (isOpen: boolean): void => {
    if (!context) {
      beside.setAttribute("aria-expanded", String(isOpen));
    }
  };
  const close = (): void => {
    if (listening.signal.aborted) {
      return;
    }
    node.remove();
    closings.delete(beside);
    listening.abort();
    tellOpen(false);
  };
  const goBack = (): void => {
    if (listening.signal.aborted) {
      return;
    }
    close();
    const isWhereItWas = focusBefore?.isConnected && focusBefore !== document.body;
    const key = context && isWhereItWas ? focusBefore : keyNow();
    key.focus({ preventScroll: true });
    if (root.activeElement !== key) {
      focusBefore?.focus({ preventScroll: true });
    }
  };
  const leave = context ? goBack : close;
  const keys = rows.map(({ words, help, note, isOn, isOff = false, choose }) => {
    const key = make(
      "button",
      {
        type: "button",
        class: "menu-row",
        title: help,
        role: isOn === undefined ? "menuitem" : "menuitemcheckbox",
        onclick: ({ detail }: MouseEvent) => {
          if (isOff) {
            return;
          }
          const isFromKeyboard = detail === 0;
          if (isOn !== undefined) {
            key.ariaChecked = String(key.ariaChecked !== "true");
          } else if (isFromKeyboard) {
            goBack();
          } else {
            leave();
          }
          choose();
        },
      },
      make("span", {}, words),
      note ? make("small", { class: "menu-note" }, note) : undefined,
    );
    if (isOn !== undefined) {
      key.ariaChecked = String(isOn);
    }
    if (isOff) {
      key.ariaDisabled = "true";
    }
    return key;
  });
  const node = make(
    "div",
    {
      class: "menu sheet",
      role: "menu",
      "aria-label": name,
      ...(note && { "aria-describedby": "menu-about" }),
    },
    ...keys.flatMap((key, at) => (at > 0 && rows[at]?.isApart ? [make("hr"), key] : [key])),
    note ? make("small", { class: "menu-note", id: "menu-about" }, note) : undefined,
  );
  node.addEventListener("keydown", (event) => {
    event.stopPropagation();
    const row = keys.indexOf(focusedIn(node) as HTMLButtonElement);
    const next = { ArrowDown: row + 1, ArrowUp: row - 1, Home: 0, End: -1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      keys[(next + keys.length) % keys.length]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      goBack();
    }
  });
  root.append(node);
  closings.set(beside, close);
  const { at } = context ?? {};
  const place = at && { getBoundingClientRect: () => new DOMRect(at.x, at.y) };
  placeBesideButton(node, place ?? beside, { firstRow: keys[0], isWhole: context !== undefined });
  const before = whereUnpressed(beside);
  const closeIfKeyMoved = (): void => {
    const now = whereUnpressed(keyNow());
    if (now.every((pixels, at) => Math.abs(pixels - (before[at] ?? 0)) <= 1)) {
      return;
    }
    if (focusedIn(node)) {
      goBack();
    } else {
      close();
    }
  };
  const closeUnlessAt = (event: Event, ...kept: readonly EventTarget[]): void => {
    const path = event.composedPath();
    if (!kept.some((one) => path.includes(one))) {
      close();
    }
  };
  const { signal } = listening;
  for (const scrollsIn of [root, window]) {
    scrollsIn.addEventListener("scroll", closeIfKeyMoved, { capture: true, passive: true, signal });
  }
  let lastInRoot: Event | undefined;
  const leaveInRoot = (event: Event): void => {
    lastInRoot = event;
    closeUnlessAt(event, node, ...(context ? [] : [beside]));
  };
  const leaveOnHost = (event: Event): void => {
    if (event !== lastInRoot) {
      close();
    }
  };
  const leaveOutside = (event: Event): void => closeUnlessAt(event, root.host);
  root.addEventListener("pointerdown", leaveInRoot, { capture: true, signal });
  root.host.addEventListener("pointerdown", leaveOnHost, { signal });
  addEventListener("pointerdown", leaveOutside, { capture: true, signal });
  addEventListener("resize", closeIfKeyMoved, { signal });
  addEventListener("blur", leave, { signal });
  tellOpen(true);
  keys[0]?.focus();
  return leave;
}
