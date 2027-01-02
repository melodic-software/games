import { make } from "../dom/element.ts";
import { focusedNow } from "../dom/shadow-root.ts";
import { placeBesideButton } from "../placement/place-beside.ts";
import { hearFirst } from "../tooltips/hear-first.ts";
import { button } from "./button.ts";
import type { PointInWindow } from "./context-menu.ts";

export type Anchor = Pick<Element, "getBoundingClientRect">;
export interface NoticeAction {
  readonly words: string;
  readonly help: string;
  /** A notice goes away as soon as its action is no longer offered. */
  readonly isOffered: () => boolean;
  readonly act: () => void;
}
interface Given {
  readonly root: ShadowRoot;
  readonly signal: AbortSignal;
}

const millisecondsShown = 5000;
const pixelsOfPointer = 24;

/**
 * Says shortly what was done, at the place where it was done. One notice stands at a time. It goes
 * away after a few seconds, with Escape and with a press beside it. It waits while a pointer that
 * moved onto it, or the keyboard, is on it. Add `node` to the screen before the first notice.
 */
export function openNotices({ root, signal }: Given) {
  const node = make("div", { role: "status" });
  const heldBy = new Set<"pointer" | "keyboard">();
  let pointer: PointInWindow | undefined;
  let pointerAtStart: PointInWindow | undefined;
  let focusBefore: HTMLElement | undefined;
  let offered: NoticeAction | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function close(): void {
    clearTimeout(timer);
    heldBy.clear();
    offered = undefined;
    const hadFocus = node.contains(root.activeElement);
    node.replaceChildren();
    if (hadFocus) {
      focusBefore?.focus({ preventScroll: true });
    }
  }
  function closeLater(): void {
    clearTimeout(timer);
    timer = setTimeout(close, millisecondsShown);
  }
  function hold(by: "pointer" | "keyboard", isOnNotice: boolean): void {
    const wasHeld = heldBy.size > 0;
    heldBy[isOnNotice ? "add" : "delete"](by);
    if (heldBy.size > 0) {
      clearTimeout(timer);
    } else if (wasHeld) {
      closeLater();
    }
  }
  const isOnNotice = (target: EventTarget | null): boolean =>
    target instanceof Node && node.contains(target);

  hearFirst({ root, signal }, "pointermove", ({ target, pointerType, clientX: x, clientY: y }) => {
    pointer = { x, y };
    if (pointerAtStart && (pointerAtStart.x !== x || pointerAtStart.y !== y)) {
      pointerAtStart = undefined;
    }
    if (target !== root.host && pointerType !== "touch") {
      hold("pointer", !pointerAtStart && isOnNotice(target));
    }
  });
  hearFirst({ root, signal }, "pointerdown", ({ target, clientX: x, clientY: y }) => {
    pointer = { x, y };
    if (target !== root.host && !isOnNotice(target)) {
      close();
    }
  });
  hearFirst({ root, signal }, "keydown", ({ key }) => key === "Escape" && close());
  for (const edge of [root.host, root]) {
    edge.addEventListener("pointerleave", () => hold("pointer", false), { signal });
  }
  node.addEventListener("focusin", () => hold("keyboard", true));
  node.addEventListener("focusout", () => hold("keyboard", false));
  signal.addEventListener("abort", close);

  function keyFor({ words, help, isOffered, act }: NoticeAction): HTMLButtonElement {
    const press = (): void => {
      const isStillOffered = isOffered();
      close();
      if (isStillOffered) {
        act();
      }
    };
    const key = button({ words }, press, "small");
    key.title = help;
    return key;
  }
  return {
    node,
    close,
    tell(words: string, anchor: Anchor, action?: NoticeAction): void {
      close();
      offered = action;
      pointerAtStart = pointer;
      focusBefore = focusedNow(root);
      const card = make(
        "div",
        { class: "notice sheet" },
        make("span", {}, words),
        action && keyFor(action),
      );
      node.append(card);
      placeClearOfPointer(card, anchor, pointer);
      closeLater();
    },
    check(): void {
      if (offered?.isOffered() === false) {
        close();
      }
    },
  };
}

function placeClearOfPointer(
  card: HTMLElement,
  anchor: Anchor,
  pointer: PointInWindow | undefined,
): void {
  placeBesideButton(card, anchor, {});
  if (!pointer) {
    return;
  }
  const { x, y } = pointer;
  const covered = new DOMRect(x, y, pixelsOfPointer, pixelsOfPointer);
  const { left, right, top, bottom } = card.getBoundingClientRect();
  const isUnderPointer =
    left < covered.right && right > covered.left && top < covered.bottom && bottom > covered.top;
  if (isUnderPointer) {
    const both = around(anchor.getBoundingClientRect(), covered);
    placeBesideButton(card, { getBoundingClientRect: () => both }, {});
  }
}
function around(one: DOMRect, other: DOMRect): DOMRect {
  const [left, top] = [Math.min(one.left, other.left), Math.min(one.top, other.top)];
  const [right, bottom] = [Math.max(one.right, other.right), Math.max(one.bottom, other.bottom)];
  return new DOMRect(left, top, right - left, bottom - top);
}
