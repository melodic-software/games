import { make } from "../dom/element.ts";
import { focusedIn, rootOf } from "../dom/shadow-root.ts";

export interface MenuRow {
  readonly words: string;
  readonly note?: string;
  readonly isOn?: boolean;
  readonly choose: () => void;
}

const pixelsFromTheKey = 6;
const pixelsFromTheEdge = 8;
const shareOfTheWindow = 0.6;
const closings = new WeakMap<HTMLElement, () => void>();

function sizeWithAllRoom(node: HTMLElement): DOMRect {
  node.style.left = "0px";
  node.style.top = "0px";
  return node.getBoundingClientRect();
}

function whereUnpressed(key: HTMLElement): readonly number[] {
  const { x, y } = key.getBoundingClientRect();
  const pressedBy = new DOMMatrixReadOnly(getComputedStyle(key).transform);
  return [x - pressedBy.e, y - pressedBy.f, innerWidth, innerHeight];
}

function placeClearOfKey(node: HTMLElement, beside: HTMLElement, firstRow: HTMLElement): void {
  const isWithoutDoctype = document.compatMode === "BackCompat";
  const windowWithoutScrollbars = isWithoutDoctype ? document.body : document.documentElement;
  const { clientWidth, clientHeight } = windowWithoutScrollbars;
  const key = beside.getBoundingClientRect();
  const whole = sizeWithAllRoom(node);
  const row = firstRow.getBoundingClientRect();
  const fewestReadablePixels = row.top - whole.top + 1.5 * row.height;
  const least = Math.min(whole.height, fewestReadablePixels);
  const below = clientHeight - pixelsFromTheEdge - key.bottom - pixelsFromTheKey;
  const above = key.top - pixelsFromTheKey - pixelsFromTheEdge;
  const left = key.left - pixelsFromTheKey - pixelsFromTheEdge;
  const right = clientWidth - pixelsFromTheEdge - key.right - pixelsFromTheKey;
  const isAside = Math.max(below, above) < least && Math.max(left, right) >= least;
  const isBelow = whole.height <= below || below >= above;
  let room = isBelow ? below : above;
  if (isAside) {
    room = clientHeight - 2 * pixelsFromTheEdge;
    node.style.minWidth = "0";
    node.style.maxWidth = `${Math.max(left, right)}px`;
  }
  const most = isAside ? room : Math.max(shareOfTheWindow * clientHeight, least);
  node.style.maxHeight = `${Math.min(room, most)}px`;
  const { width, height } = node.getBoundingClientRect();
  let x = key.left;
  let y = isBelow ? key.bottom + pixelsFromTheKey : key.top - pixelsFromTheKey - height;
  if (isAside) {
    x = right >= left ? key.right + pixelsFromTheKey : key.left - pixelsFromTheKey - width;
    y = key.top;
  }
  const inWindow = (start: number, size: number, all: number): number =>
    Math.max(pixelsFromTheEdge, Math.min(start, all - size - pixelsFromTheEdge));
  node.style.left = `${inWindow(x, width, clientWidth)}px`;
  node.style.top = `${inWindow(y, height, clientHeight)}px`;
}

/**
 * A short list that opens beside the key that was pressed, and goes away by itself. The same key
 * pressed again closes it.
 */
export function openMenu(
  beside: HTMLElement,
  name: string,
  rows: readonly MenuRow[],
  note?: string,
): () => void {
  const closeAgain = closings.get(beside);
  if (closeAgain) {
    closeAgain();
    return closeAgain;
  }
  const listening = new AbortController();
  const close = (): void => {
    node.remove();
    closings.delete(beside);
    listening.abort();
    beside.setAttribute("aria-expanded", "false");
  };
  const goBack = (): void => {
    close();
    beside.focus({ preventScroll: true });
  };
  const leave = (event: Event): void => {
    const path = event.composedPath();
    if (!path.includes(node) && !path.includes(beside)) {
      close();
    }
  };
  const keys = rows.map(({ words, note, isOn, choose }) => {
    const key = make(
      "button",
      {
        type: "button",
        class: "menu-row",
        role: isOn === undefined ? "menuitem" : "menuitemcheckbox",
        onclick: ({ detail }: MouseEvent) => {
          const isFromKeyboard = detail === 0;
          if (isOn !== undefined) {
            key.ariaChecked = String(key.ariaChecked !== "true");
          } else if (isFromKeyboard) {
            goBack();
          } else {
            close();
          }
          choose();
        },
      },
      words,
      note ? make("small", { class: "menu-note" }, note) : undefined,
    );
    if (isOn !== undefined) {
      key.ariaChecked = String(isOn);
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
    ...keys,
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
  const root = rootOf(beside);
  root.append(node);
  closings.set(beside, close);
  const [firstRow = node] = keys;
  placeClearOfKey(node, beside, firstRow);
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
  const { signal } = listening;
  for (const scrollsIn of [root, window]) {
    scrollsIn.addEventListener("scroll", closeIfKeyMoved, { capture: true, passive: true, signal });
    scrollsIn.addEventListener("pointerdown", leave, { capture: true, signal });
  }
  addEventListener("resize", closeIfKeyMoved, { signal });
  addEventListener("blur", close, { signal });
  beside.setAttribute("aria-expanded", "true");
  keys[0]?.focus();
  return close;
}
