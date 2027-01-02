import { withContextMenu } from "../controls/context-menu.ts";
import { make, say } from "../dom/element.ts";
import { placeBesideButton, placeBesideRow } from "../placement/place-beside.ts";
import { hearFirst } from "./hear-first.ts";
import { followMouse } from "./hover.ts";
import { followKeyboard } from "./keyboard.ts";
import { openOnLongPress } from "./long-press.ts";
import { controlUnder, readLines, takeTitle } from "./tooltip-text.ts";

const waitMilliseconds = 350;
const leaveMilliseconds = 400;
const textSources = ["title", "aria-label", "aria-description"];
const closingKinds = ["pointerdown", "keydown", "wheel"] as const;

function isInView(control: HTMLElement): boolean {
  const { left, right, top, bottom } = control.getBoundingClientRect();
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  const holds = (box: Pick<DOMRect, "left" | "right" | "top" | "bottom">): boolean =>
    x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  let { position } = getComputedStyle(control);
  for (let at = control.parentElement; at && position !== "fixed"; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (position === "absolute" && style.position === "static") {
      continue;
    }
    if (style.overflow !== "visible" && !holds(at.getBoundingClientRect())) {
      return false;
    }
    ({ position } = style);
  }
  return holds({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
}

function makeCard() {
  const name = make("span");
  const key = make("kbd");
  const first = make("div", { class: "tip-name" }, name, key);
  const second = make("div", { class: "tip-description" });
  const node = make(
    "div",
    { class: "tip", popover: "manual", "aria-hidden": "true" },
    first,
    second,
  );
  const hide = (): void => {
    if (node.matches(":popover-open")) {
      node.hidePopover();
    }
  };
  function show(control: HTMLElement): boolean {
    const lines = control.checkVisibility() && isInView(control) ? readLines(control) : undefined;
    if (!lines) {
      hide();
      return false;
    }
    say(name, lines.name);
    say(key, lines.key);
    say(second, lines.description);
    first.hidden = lines.name === "";
    key.hidden = lines.key === "";
    second.hidden = lines.description === "";
    node.showPopover();
    const menu = control.closest<HTMLElement>("[role=menu]");
    if (menu) {
      placeBesideRow(node, control, menu);
    } else {
      placeBesideButton(node, control, { isCentered: true });
    }
    return true;
  }
  return { node, show, hide };
}

function makeTooltip() {
  const { node, show, hide } = makeCard();
  let shown: HTMLElement | undefined;
  let coming: HTMLElement | undefined;
  let opening = 0;
  let closing = 0;
  const texts = new MutationObserver((changes) => {
    for (const { target } of changes) {
      takeTitle(target as HTMLElement);
    }
    if (shown && changes.some(({ target }) => target === shown) && !show(shown)) {
      close();
    }
  });

  function watch(control: HTMLElement): void {
    takeTitle(control);
    texts.observe(control, { attributeFilter: textSources });
  }
  function close(): void {
    clearTimeout(opening);
    clearTimeout(closing);
    coming = undefined;
    shown = undefined;
    hide();
  }
  function open(control: HTMLElement, isByKeyboard = false): boolean {
    close();
    node.inert = isByKeyboard;
    shown = show(control) ? control : undefined;
    return shown !== undefined;
  }
  return {
    node,
    get control() {
      return shown;
    },
    watch,
    open,
    close,
    follow(): void {
      if (shown && !show(shown)) {
        close();
      }
    },
    openSoon(control: HTMLElement, isByKeyboard = false): void {
      watch(control);
      clearTimeout(opening);
      coming = control;
      opening = window.setTimeout(() => open(control, isByKeyboard), waitMilliseconds);
    },
    cancelOpening(control: HTMLElement): void {
      if (coming === control) {
        clearTimeout(opening);
        coming = undefined;
      }
    },
    closeSoon(): void {
      clearTimeout(closing);
      closing = window.setTimeout(close, leaveMilliseconds);
    },
    stay: (): void => clearTimeout(closing),
    remove(): void {
      close();
      texts.disconnect();
      node.remove();
    },
  };
}

/**
 * Says what a control is called, which key does the same, and what it does, when a mouse or a finger
 * rests on it or a key moves the focus to it, not when a script does. It takes the words from the accessible name and
 * description, and turns a `title` into the one that is missing. Answers with a way to end it.
 */
export function openTips(root: ShadowRoot): () => void {
  const tooltip = makeTooltip();
  const over = new AbortController();
  const { signal } = over;
  root.append(tooltip.node);

  for (const kind of closingKinds) {
    hearFirst({ root, signal }, kind, tooltip.close);
  }
  hearFirst({ root, signal }, "scroll", tooltip.follow);
  root.addEventListener("focusout", tooltip.close, { signal });
  const mouse = followMouse({ root, tooltip, signal });
  const stopLongPress = openOnLongPress({
    root,
    signal,
    open: (control) => tooltip.open(control),
    find(target) {
      const control = withContextMenu(target) ? undefined : controlUnder(target);
      if (control) {
        tooltip.watch(control);
      }
      return control && readLines(control) ? control : undefined;
    },
  });
  followKeyboard({
    root,
    signal,
    reach(control) {
      if (!mouse.isStillOnPressed(control)) {
        tooltip.openSoon(control, true);
      }
    },
  });
  return () => {
    over.abort();
    stopLongPress();
    tooltip.remove();
  };
}
