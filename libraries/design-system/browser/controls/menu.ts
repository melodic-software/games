import { make } from "../dom/element.ts";
import { focusedIn, rootOf } from "../dom/shadow-root.ts";
import { placeBesideButton } from "../placement/place-beside.ts";

export interface MenuRow {
  readonly words: string;
  /** What the row does, for its tooltip. */
  readonly help?: string;
  readonly note?: string;
  readonly isOn?: boolean;
  /** It can be reached and read, but not chosen. The note says why. */
  readonly isOff?: boolean;
  readonly choose: () => void;
}

export interface MenuOptions {
  readonly note?: string | undefined;
  /** What stands above the rows. Its menu items are reached as rows are, and call `choose` when they are pressed. */
  readonly above?: ((choose: Choose) => HTMLElement) | undefined;
}
type Choose = (press: MouseEvent, act: () => void) => void;

const closings = new WeakMap<HTMLElement, () => void>();

function whereUnpressed(key: HTMLElement): readonly number[] {
  const { x, y } = key.getBoundingClientRect();
  const pressedBy = new DOMMatrixReadOnly(getComputedStyle(key).transform);
  return [x - pressedBy.e, y - pressedBy.f, innerWidth, innerHeight];
}

/**
 * A short list that opens beside the key that was pressed, and goes away by itself. The same key
 * pressed again closes it.
 */
export function openMenu(
  beside: HTMLElement,
  name: string,
  rows: readonly MenuRow[],
  { note, above }: MenuOptions = {},
): () => void {
  const closeAgain = closings.get(beside);
  if (closeAgain) {
    closeAgain();
    return closeAgain;
  }
  const listening = new AbortController();
  const close = (): void => {
    if (listening.signal.aborted) {
      return;
    }
    node.remove();
    closings.delete(beside);
    listening.abort();
    beside.setAttribute("aria-expanded", "false");
  };
  const goBack = (): void => {
    close();
    beside.focus({ preventScroll: true });
  };
  const choose: Choose = ({ detail }, act) => {
    const isFromKeyboard = detail === 0;
    if (isFromKeyboard) {
      goBack();
    } else {
      close();
    }
    act();
  };
  const keys = rows.map(({ words, help, note, isOn, isOff = false, choose: act }) => {
    const key = make(
      "button",
      {
        type: "button",
        class: "menu-row",
        title: help,
        role: isOn === undefined ? "menuitem" : "menuitemcheckbox",
        onclick: (press: MouseEvent) => {
          if (isOff) {
            return;
          }
          if (isOn === undefined) {
            choose(press, act);
          } else {
            key.ariaChecked = String(key.ariaChecked !== "true");
            act();
          }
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
  const head = above?.(choose);
  const node = make(
    "div",
    {
      class: "menu sheet",
      role: "menu",
      "aria-label": name,
      ...(note && { "aria-describedby": "menu-about" }),
    },
    head,
    ...keys,
    note ? make("small", { class: "menu-note", id: "menu-about" }, note) : undefined,
  );
  const items = [...node.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  node.addEventListener("keydown", (event) => {
    event.stopPropagation();
    const row = items.indexOf(focusedIn(node) as HTMLElement);
    const next = { ArrowDown: row + 1, ArrowUp: row - 1, Home: 0, End: -1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      goBack();
    }
  });
  const root = rootOf(beside);
  root.append(node);
  closings.set(beside, close);
  placeBesideButton(node, beside, { firstRow: keys[0] ?? head });
  const before = whereUnpressed(beside);
  const closeIfKeyMoved = (): void => {
    const now = whereUnpressed(beside);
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
    closeUnlessAt(event, node, beside);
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
  addEventListener("blur", close, { signal });
  beside.setAttribute("aria-expanded", "true");
  const chosen = items.find((item) => item.matches('[role="menuitemradio"][aria-checked="true"]'));
  (chosen ?? items[0])?.focus();
  return close;
}
