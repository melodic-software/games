import { make, say } from "../dom/element.ts";
import { placeBesideButton, placeBesideRow } from "../placement/place-beside.ts";
import { hearFirst } from "./hear-first.ts";
import { followMouse } from "./hover.ts";
import { openOnLongPress } from "./long-press.ts";
import { controlWithFocus, readLines, takeTitle } from "./tooltip-text.ts";

const waitMilliseconds = 350;
const leaveMilliseconds = 400;
const textSources = ["title", "aria-label", "aria-description"];
const closingKinds = ["pointerdown", "keydown", "wheel"] as const;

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
    const lines = control.checkVisibility() ? readLines(control) : undefined;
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
 * rests on it or the keyboard comes to it. It takes the words from the accessible name and
 * description, and turns a `title` into the one that is missing. Answers with a way to end it.
 */
export function openTips(root: ShadowRoot): () => void {
  const tooltip = makeTooltip();
  const over = new AbortController();
  const { signal } = over;
  let isPointing = false;
  root.append(tooltip.node);

  for (const kind of closingKinds) {
    hearFirst({ root, signal }, kind, tooltip.close);
  }
  root.addEventListener("focusout", tooltip.close, { signal });
  hearFirst({ root, signal }, "pointerdown", () => (isPointing = true));
  hearFirst({ root, signal }, "keydown", () => (isPointing = false));
  const mouse = followMouse({ root, tooltip, signal });
  const stopLongPress = openOnLongPress({
    root,
    signal,
    open: tooltip.open,
    hasTooltip(control) {
      tooltip.watch(control);
      return readLines(control) !== undefined;
    },
  });
  root.addEventListener(
    "focusin",
    ({ target }) => {
      const control = controlWithFocus(target);
      const isReached = target instanceof Element && target.matches(":focus-visible");
      if (control && isReached && !isPointing && !mouse.isStillOnPressed(control)) {
        tooltip.openSoon(control, true);
      }
    },
    { signal },
  );
  return () => {
    over.abort();
    stopLongPress();
    tooltip.remove();
  };
}
