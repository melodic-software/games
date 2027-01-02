import { endsAboveKeyboard, make, tellFocus } from "@melodic-software/design-system";

import { fromBase64 } from "../base64.ts";

const sign = "data-screen-feedback";

interface Look {
  readonly name: "tool" | "launcher";
  readonly parts: readonly URL[];
  readonly own: URL;
}

export function openHost({ name, parts, own }: Look, signal: AbortSignal, removed: () => void) {
  const host = make("div", { [sign]: name, popover: "manual" });
  const root = host.attachShadow({ mode: "closed" });
  tellFocus(root);
  const theme = new CSSStyleSheet();
  const ownStyle = sheetOf(textOf(own.href));
  const partSheets = parts.map(({ href }) => sheetOf(textOf(href)));
  const worn = new Map<string, CSSStyleSheet>();
  const lieAgain = endsAboveKeyboard(host);
  let opened: readonly HTMLDialogElement[] = [];

  function wear(url: string): void {
    if (!worn.has(url)) {
      worn.set(url, sheetOf(textOf(url)));
    }
    dress();
  }
  function dress(): void {
    root.adoptedStyleSheets = [...partSheets, ...worn.values(), ownStyle, theme];
  }
  dress();

  function moveInto(holder: Element): void {
    if (host.isConnected && "moveBefore" in holder) {
      holder.moveBefore(host, null);
      return;
    }
    const focused = root.activeElement as HTMLElement | null;
    holder.append(host);
    host.showPopover();
    focused?.focus({ preventScroll: true });
  }
  function topDialog(): Element | undefined {
    const openedLast = opened.findLast((one) => one.matches(":modal"));
    return openedLast ?? [...document.querySelectorAll("dialog:modal")].at(-1);
  }
  function noteDialog({ target }: Event): void {
    if (target instanceof HTMLDialogElement) {
      opened = [...opened.filter((one) => one !== target), ...(target.open ? [target] : [])];
    }
  }
  function raise(): void {
    const holder: Element | null = topDialog() ?? document.documentElement;
    if (!holder) {
      return;
    }
    if (host.parentNode !== holder) {
      moveInto(holder);
    }
    if (host.matches(":popover-open")) {
      host.hidePopover();
    }
    host.showPopover();
  }
  const removals = new MutationObserver(() => {
    if (!host.isConnected) {
      removed();
    }
  });
  const isAbove = ({ target }: Event): boolean =>
    target instanceof HTMLDialogElement ||
    (target instanceof HTMLElement && target !== host && target.matches(":popover-open"));

  return {
    host,
    root,
    theme,
    screen: { wear },
    raise,
    open(): void {
      raise();
      removals.observe(document, { subtree: true, childList: true });
      addEventListener("toggle", noteDialog, { capture: true, signal });
      addEventListener("toggle", (event) => isAbove(event) && raise(), { capture: true, signal });
      addEventListener("fullscreenchange", raise, { capture: true, signal });
    },
    close(): void {
      lieAgain();
      removals.disconnect();
      host.remove();
    },
  };
}

function sheetOf(text: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(text);
  return sheet;
}

export const bytesOf = (url: string): Uint8Array<ArrayBuffer> =>
  fromBase64(url.slice(url.indexOf(",") + 1));
const textOf = (url: string): string =>
  url.slice(0, url.indexOf(",")).endsWith(";base64")
    ? new TextDecoder().decode(bytesOf(url))
    : decodeURIComponent(url.slice(url.indexOf(",") + 1));
