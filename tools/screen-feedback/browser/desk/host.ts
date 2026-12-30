import { loadLetters, make, partStyles } from "@melodic-software/design-system";

const own = new URL("./desk.css", import.meta.url);
const sign = "data-screen-feedback";

/** The element that holds the tool. It lies above everything else on the page, and the page cannot look inside. */
export function openHost(signal: AbortSignal, removed: () => void) {
  const host = make("div", { [sign]: "", popover: "manual" });
  const root = host.attachShadow({ mode: "closed" });
  const theme = new CSSStyleSheet();
  const ownStyle = sheetOf(textOf(own.href));
  const parts = partStyles.map(({ href }) => sheetOf(textOf(href)));
  const worn = new Map<string, CSSStyleSheet>();

  function wear(address: string): void {
    worn.getOrInsertComputed(address, () => sheetOf(textOf(address)));
    dress();
  }
  // Why: the theme comes last, so that it wins over the parts.
  function dress(): void {
    root.adoptedStyleSheets = [...parts, ...worn.values(), ownStyle, theme];
  }
  dress();

  function moveInto(holder: Element): void {
    // Why: only a move keeps the focus and the state of the fields. A browser that has none gets the focus back afterwards.
    if (host.isConnected && "moveBefore" in holder) {
      holder.moveBefore(host, null);
      return;
    }
    const focused = root.activeElement as HTMLElement | null;
    holder.append(host);
    host.showPopover();
    focused?.focus({ preventScroll: true });
  }
  // Why: an open dialog makes everything outside of it dead, and what is opened later lies above.
  function raise(): void {
    const dialogs = document.querySelectorAll("dialog:modal");
    const holder: Element | null = [...dialogs].at(-1) ?? document.documentElement;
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
      addEventListener("toggle", (event) => isAbove(event) && raise(), {
        capture: true,
        signal,
      });
      addEventListener("fullscreenchange", raise, { capture: true, signal });
    },
    loadLetters: () => loadLetters(({ href }) => bytesOf(href)),
    close(): void {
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

// Why: a strict page loads nothing from elsewhere, so styles and letters come with the script.
const bytesOf = (address: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.fromBase64(address.slice(address.indexOf(",") + 1));
const textOf = (address: string): string =>
  address.slice(0, address.indexOf(",")).endsWith(";base64")
    ? new TextDecoder().decode(bytesOf(address))
    : decodeURIComponent(address.slice(address.indexOf(",") + 1));
