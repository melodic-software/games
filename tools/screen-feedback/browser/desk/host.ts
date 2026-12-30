import { colorRule, loadLetters, make, partStyles } from "@melodic-software/design-system";

const own = new URL("./desk.css", import.meta.url);
const sign = "data-screen-feedback";
const nameOfLight = "(prefers-color-scheme: light)";

/** The element that holds the tool. It lies above everything else on the page, and the page cannot look inside. */
export function openHost(signal: AbortSignal, removed: () => void) {
  const host = make("div", { [sign]: "", popover: "manual" });
  const root = host.attachShadow({ mode: "closed" });
  const isLight = matchMedia(nameOfLight);
  const colors = sheetOf(colorRule(":host"));
  const ownStyle = sheetOf(textOf(own.href));
  const parts = partStyles.map(({ href }) => sheetOf(textOf(href)));
  const worn = new Map<string, CSSStyleSheet>();

  function wear(address: string): void {
    worn.getOrInsertComputed(address, () => sheetOf(textOf(address)));
    root.adoptedStyleSheets = [colors, ...parts, ...worn.values(), ownStyle];
  }
  const takeColors = (): void =>
    colors.replaceSync(colorRule(":host", isLight.matches ? "light" : "dark"));
  isLight.addEventListener("change", takeColors, { signal });
  takeColors();
  root.adoptedStyleSheets = [colors, ...parts, ownStyle];

  // Why: an open dialog makes everything outside of it dead, and what is opened later lies above.
  function raise(): void {
    const dialogs = document.querySelectorAll("dialog:modal");
    const holder: Element | null = [...dialogs].at(-1) ?? document.documentElement;
    if (!holder) {
      return;
    }
    if (host.parentNode !== holder) {
      if (host.isConnected) {
        holder.moveBefore(host, null);
      } else {
        holder.append(host);
      }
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
