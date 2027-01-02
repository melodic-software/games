import { withContextMenu } from "../controls/context-menu.ts";
import { make, say } from "../dom/element.ts";
import { placeBesideButton, placeBesideRow } from "../placement/place-beside.ts";
import { hearFirst } from "./hear-first.ts";
import { followMouse } from "./hover.ts";
import { followKeyboard } from "./keyboard.ts";
import { openOnLongPress } from "./long-press.ts";
import { controlUnder, readLines, takeTitle } from "./tooltip-text.ts";

const nameMilliseconds = 700;
const explanationMilliseconds = 1500;
const crossingMilliseconds = 300;
const textSources = ["title", "aria-label", "aria-description", "aria-keyshortcuts"];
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
  function show(control: HTMLElement, isExplained: boolean): boolean {
    const lines = control.checkVisibility() && isInView(control) ? readLines(control) : undefined;
    if (!(lines && (isExplained || lines.name))) {
      hide();
      return false;
    }
    say(name, lines.name);
    say(key, lines.key);
    say(second, lines.description);
    first.hidden = lines.name === "" && lines.key === "";
    name.hidden = lines.name === "";
    key.hidden = lines.key === "";
    second.hidden = !isExplained || lines.description === "";
    node.togglePopover(true);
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
  let isExplained = false;
  let coming: HTMLElement | undefined;
  let opening = 0;
  let closing = 0;
  const texts = new MutationObserver((changes) => {
    for (const { target } of changes) {
      takeTitle(target as HTMLElement);
    }
    if (shown && changes.some(({ target }) => target === shown) && !show(shown, isExplained)) {
      close();
    }
  });

  function watch(control: HTMLElement): void {
    takeTitle(control);
    texts.observe(control, { attributeFilter: textSources });
  }
  function cancelOpening(control: HTMLElement | undefined): void {
    if (coming === control) {
      clearTimeout(opening);
      coming = undefined;
    }
  }
  function stay(): void {
    clearTimeout(closing);
    closing = 0;
  }
  function closeShown(): void {
    stay();
    cancelOpening(shown);
    shown = undefined;
    hide();
  }
  function close(): void {
    cancelOpening(coming);
    closeShown();
  }
  function reveal(control: HTMLElement, isWhole: boolean, isByKeyboard = false): boolean {
    node.inert = isByKeyboard;
    isExplained = isWhole;
    shown = show(control, isWhole) ? control : undefined;
    return shown !== undefined;
  }
  return {
    node,
    get control() {
      return shown;
    },
    get isCrossed() {
      return closing !== 0;
    },
    watch,
    open(control: HTMLElement): boolean {
      close();
      return reveal(control, true);
    },
    close,
    closeShown,
    cancelOpening,
    follow(): void {
      if (shown && !show(shown, isExplained)) {
        close();
      }
    },
    openSoon(control: HTMLElement, isByKeyboard = false): void {
      watch(control);
      clearTimeout(opening);
      coming = control;
      opening = window.setTimeout(() => {
        stay();
        reveal(control, false, isByKeyboard);
        opening = window.setTimeout(() => {
          coming = undefined;
          reveal(control, true, node.inert);
        }, explanationMilliseconds - nameMilliseconds);
      }, nameMilliseconds);
    },
    closeSoon(): void {
      stay();
      closing = window.setTimeout(closeShown, crossingMilliseconds);
    },
    stay(): void {
      stay();
      node.inert = false;
    },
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
