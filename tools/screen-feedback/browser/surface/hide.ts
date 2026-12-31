import type { ToolInPage } from "../../core/wire.ts";
import { addClosedRoot, privateParts, rootsIn } from "./private.ts";
import { watchPasswords } from "./shown-passwords.ts";

const longestHiddenMilliseconds = 2500;
const hostsHere = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>("[data-screen-feedback]")].filter(
    (host) => host instanceof HTMLElement,
  );
const inPicture = "--in-picture";

type Styled = Element & ElementCSSInlineStyle;
type Undo = () => void;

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

const applyStyleNow = (element: Element): void => void getComputedStyle(element).opacity;
const showsPageFromBefore = (): boolean =>
  document.querySelector(":root:active-view-transition") !== null;

function isPainted(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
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
  const changes = new MutationObserver(hideParts);

  const isAllHidden = (): boolean =>
    !showsPageFromBefore() &&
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
      applyStyleNow(part);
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
      patience = setTimeout(show, longestHiddenMilliseconds);
      await isPainted();
      return isAllHidden();
    },
    show,
  };
}
