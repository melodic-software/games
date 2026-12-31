import { make } from "../dom/element.ts";
import { focusedIn, rootOf } from "../dom/shadow-root.ts";

export interface MenuRow {
  readonly words: string;
  readonly note?: string;
  readonly choose: () => void;
}

const pixelsFromTheKey = 6;
const pixelsFromTheEdge = 8;
const shareOfTheWindow = 0.6;
const closings = new WeakMap<HTMLElement, () => void>();

/**
 * Below the key, or else on the side of it with more room, and no higher than that room, so that
 * the menu never covers the key. Where not even a row and a half would show, it stands to the left
 * or right.
 */
// Why: CSS anchor positioning does not follow a transformed key before Firefox 164.
function place(node: HTMLElement, beside: HTMLElement, firstRow: HTMLElement): void {
  // Why: unlike innerWidth, this leaves out the scrollbars of the page.
  const { clientWidth, clientHeight } = document.scrollingElement ?? document.documentElement;
  const key = beside.getBoundingClientRect();
  // Why: a fixed box is only as wide as the room to its right, so it is measured from the left.
  node.style.left = "0px";
  node.style.top = "0px";
  const whole = node.getBoundingClientRect();
  const row = firstRow.getBoundingClientRect();
  const least = Math.min(whole.height, row.top - whole.top + 1.5 * row.height);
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
  // Why: aside, the rows are narrower and so taller than when measured, and the height is free.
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
export function openMenu(beside: HTMLElement, name: string, rows: readonly MenuRow[]): void {
  const closeAgain = closings.get(beside);
  if (closeAgain) {
    closeAgain();
    return;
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
  const keys = rows.map(({ words, note, choose }) =>
    make(
      "button",
      {
        type: "button",
        class: "menu-row",
        role: "menuitem",
        onclick: ({ detail }: MouseEvent) => {
          const isFromKeyboard = detail === 0;
          if (isFromKeyboard) {
            goBack();
          } else {
            close();
          }
          choose();
        },
      },
      words,
      note ? make("small", { class: "menu-note" }, note) : undefined,
    ),
  );
  const node = make("div", { class: "menu sheet", role: "menu", "aria-label": name }, ...keys);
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
  place(node, beside, firstRow);
  const whereNow = (): string => {
    const { x, y } = beside.getBoundingClientRect();
    return [x, y, innerWidth, innerHeight].join(" ");
  };
  const stood = whereNow();
  // Why: a menu that stayed behind could come to lie over its key, or leave the window. An event
  // alone says little: a resize from before the menu opened can arrive after it.
  const follow = (): void => {
    if (whereNow() === stood) {
      return;
    }
    if (focusedIn(node)) {
      goBack();
    } else {
      close();
    }
  };
  const { signal } = listening;
  // Why: a scroll inside a shadow root never reaches the window.
  for (const heard of [root, window]) {
    heard.addEventListener("scroll", follow, { capture: true, passive: true, signal });
  }
  addEventListener("resize", follow, { signal });
  addEventListener("pointerdown", leave, { capture: true, signal });
  beside.setAttribute("aria-expanded", "true");
  keys[0]?.focus();
}
