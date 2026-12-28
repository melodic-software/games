import { make } from "../dom/element.ts";
import { focusedIn, rootOf } from "../dom/shadow-root.ts";

export interface MenuRow {
  readonly words: string;
  readonly note?: string;
  readonly choose: () => void;
}

const pixelsFromTheKey = 6;
const pixelsFromTheEdge = 8;
const closings = new WeakMap<HTMLElement, () => void>();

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
  const close = (): void => {
    node.remove();
    closings.delete(beside);
    removeEventListener("pointerdown", leave, true);
    beside.setAttribute("aria-expanded", "false");
  };
  const goBack = (): void => {
    close();
    beside.focus({ preventScroll: true });
  };
  const leave = (event: PointerEvent): void => {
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
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const place = keys.indexOf(focusedIn(node) as HTMLButtonElement);
    if (step) {
      event.preventDefault();
      keys[(place + step + keys.length) % keys.length]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      goBack();
    }
  });
  rootOf(beside).append(node);
  closings.set(beside, close);
  const box = beside.getBoundingClientRect();
  const isLow = box.bottom + node.offsetHeight > innerHeight - pixelsFromTheEdge;
  node.style.left = `${Math.min(box.left, innerWidth - node.offsetWidth - pixelsFromTheEdge)}px`;
  const top = isLow
    ? box.top - node.offsetHeight - pixelsFromTheKey
    : box.bottom + pixelsFromTheKey;
  node.style.top = `${top}px`;
  beside.setAttribute("aria-expanded", "true");
  addEventListener("pointerdown", leave, true);
  keys[0]?.focus();
}
