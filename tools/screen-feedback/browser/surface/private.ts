import type { WasPassword } from "./shown-passwords.ts";

const markedPrivate = "[data-private]";
export const secret = [
  'input[type="password" i]',
  '[autocomplete~="current-password" i]',
  '[autocomplete~="new-password" i]',
  '[autocomplete~="one-time-code" i]',
  '[autocomplete*="cc-" i]',
  markedPrivate,
].join();
// Why: the tool stands in a dialog that is open, and hides itself.
const aboveThePage = ":is(:modal, :popover-open, :fullscreen):not([data-screen-feedback])";

type Root = Document | ShadowRoot;
const closedRoots = new WeakMap<Element, ShadowRoot>();
export function addClosedRoot(root: ShadowRoot): void {
  closedRoots.set(root.host, root);
}
export const rootsIn = (root: Root = document): Root[] => [
  root,
  ...[...root.querySelectorAll("*")].flatMap((element) => {
    const inside = element.shadowRoot ?? closedRoots.get(element);
    return inside ? rootsIn(inside) : [];
  }),
];

const drawnIn = (element: Element): Element | null =>
  element.assignedSlot ??
  element.parentElement ??
  (element.getRootNode() as Partial<ShadowRoot>).host ??
  null;
function isIn(element: Element, isIt: (one: Element) => boolean): boolean {
  for (let at: Element | null = element; at; at = drawnIn(at)) {
    if (isIt(at)) {
      return true;
    }
  }
  return false;
}
export const isMarkedPrivate = (element: Element): boolean =>
  isIn(element, (one) => one.matches(markedPrivate));

// Why: opacity does nothing to an element that has no box of its own.
function withBox(element: Element): Element {
  let at: Element | null = element;
  while (at && getComputedStyle(at).display === "contents") {
    at = drawnIn(at);
  }
  return at ?? document.documentElement;
}

/** The elements that hide all that is private on the page when they are hidden. */
export function privateParts(wasPassword: WasPassword): Set<Element> {
  const roots = rootsIn();
  const all = (selectors: string): Element[] =>
    roots.flatMap((root) => [...root.querySelectorAll(selectors)]);
  const isPrivate = (element: Element): boolean => element.matches(secret) || wasPassword(element);
  return new Set([
    ...[...all(secret), ...all("input").filter(wasPassword)].map(withBox),
    // Why: it is drawn above the page, and not with the private part that it belongs to.
    ...all(aboveThePage).filter((one) => isIn(one, isPrivate)),
  ]);
}
