import type { ToolInPage } from "../../core/wire.ts";
import { addClosedRoot, privateParts, rootsIn } from "./private.ts";
import { watchPasswords } from "./shown-passwords.ts";

const patienceMilliseconds = 2500;
// Why: in a drawing the tool has nothing that could be seen, and so no style.
const hostsHere = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>("[data-screen-feedback]")].filter(
    (host) => host instanceof HTMLElement,
  );
const inPicture = "--in-picture";

type Styled = Element & ElementCSSInlineStyle;
type Undo = () => void;

// Why: hardly anything that a page writes in its styles wins over the element itself.
function setStyle(element: Styled, name: string, value: string): Undo {
  const { style } = element;
  const [valueBefore, priorityBefore] = [
    style.getPropertyValue(name),
    style.getPropertyPriority(name),
  ];
  const isBare = !element.hasAttribute("style");
  style.setProperty(name, value, "important");
  return () => {
    if (style.getPropertyValue(name) === value) {
      style.setProperty(name, valueBefore, priorityBefore);
    }
    if (isBare && style.length === 0) {
      element.removeAttribute("style");
    }
  };
}

function isPainted(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  // Why: the browser draws no pictures of a frame that nobody sees.
  const sights = new IntersectionObserver((seen) => {
    if (window !== top && seen.every(({ isIntersecting }) => !isIntersecting)) {
      resolve();
    }
    sights.disconnect();
  });
  const middle = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  for (const part of [document.documentElement, middle].filter((one) => one !== null)) {
    sights.observe(part);
  }
  return promise;
}

/**
 * Hides what no picture may show, and says if it is really hidden. Playwright's screenshot does not do
 * for this: a strict page refuses its style, its masks miss what scrolls or is zoomed, and in a zoomed
 * window it takes only a part.
 */
export function openHiding(
  signal: AbortSignal,
): Pick<ToolInPage, "addClosedRoot" | "hide" | "show"> {
  const wasPassword = watchPasswords(signal);
  const hidden = new Map<Element, { readonly show: Undo; readonly move: Undo }>();
  let shownOfTool = "";
  let tools: readonly Undo[] = [];
  let patience: ReturnType<typeof setTimeout> | undefined;

  function hideParts(): void {
    for (const part of privateParts(wasPassword)) {
      if (!hidden.has(part)) {
        const move = setStyle(part as Styled, "transition-property", "none");
        hidden.set(part, { show: setStyle(part as Styled, "opacity", "0"), move });
      }
    }
    for (const root of rootsIn()) {
      changes.observe(root, {
        subtree: true,
        childList: true,
        attributeFilter: ["type", "autocomplete", "data-private"],
      });
    }
  }
  // Why: this runs before the browser paints, so nobody sees what the page adds meanwhile.
  const changes = new MutationObserver(hideParts);

  const isAllHidden = (): boolean =>
    // Why: such a transition shows a picture of the page from before.
    !document.querySelector(":root:active-view-transition") &&
    [...privateParts(wasPassword)].every((part) => getComputedStyle(part).opacity === "0") &&
    hostsHere().every((host) => getComputedStyle(host).getPropertyValue(inPicture) === shownOfTool);

  function show(): boolean {
    const isProven = shownOfTool !== "" && isAllHidden();
    clearTimeout(patience);
    changes.disconnect();
    shownOfTool = "";
    for (const undo of tools) {
      undo();
    }
    for (const { show } of hidden.values()) {
      show();
    }
    for (const [part, { move }] of hidden) {
      // Why: the browser has to see the change before it may move again. Otherwise the part would fade in.
      void getComputedStyle(part).opacity;
      move();
    }
    hidden.clear();
    return isProven;
  }
  return {
    addClosedRoot,
    async hide(withMarks) {
      show();
      shownOfTool = withMarks ? "marks" : "nothing";
      tools = hostsHere().map((host) => setStyle(host, inPicture, shownOfTool));
      hideParts();
      // Why: the program can end before it brings all of it back.
      patience = setTimeout(show, patienceMilliseconds);
      await isPainted();
      return isAllHidden();
    },
    show,
  };
}
