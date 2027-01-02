import { loadPage } from "./page-frame.ts";

type Media = HTMLImageElement | HTMLMediaElement | HTMLIFrameElement;
/** Whether all that hangs in a place can be seen or played. One that cannot is enough for "missing". */
export type Sight = "loading" | "missing" | "clear";

const isMedia = (node: EventTarget | null): node is Media =>
  node instanceof HTMLImageElement ||
  node instanceof HTMLMediaElement ||
  node instanceof HTMLIFrameElement;
const isFrameWithoutPage = (one: Media): boolean =>
  one instanceof HTMLIFrameElement && !one.hasAttribute("src");

/** Follows the pictures, films, sounds and pages in a place, whoever hangs them there. A frame also loads while it has no page yet, and that does not count. */
export function watchSight(place: HTMLElement, changed: () => void) {
  const known = new WeakMap<Media, Sight>();

  function note(event: string, sight: Sight): void {
    place.addEventListener(
      event,
      ({ target }) => {
        if (isMedia(target) && !(sight === "clear" && isFrameWithoutPage(target))) {
          known.set(target, sight);
          changed();
        }
      },
      { capture: true },
    );
  }
  note("load", "clear");
  note("loadedmetadata", "clear");
  note("error", "missing");

  const hung = (): Media[] =>
    [...place.querySelectorAll<Media>("img, audio, video, iframe")].filter(
      (one) => one.closest("[hidden]")?.contains(place) ?? true,
    );
  return {
    get now(): Sight {
      const all = hung().map((one) => known.get(one) ?? "loading");
      return (["missing", "loading"] as const).find((one) => all.includes(one)) ?? "clear";
    },
    tryAgain(): void {
      for (const one of hung().filter((each) => known.get(each) === "missing")) {
        if (one instanceof HTMLMediaElement) {
          one.load();
        } else if (one instanceof HTMLIFrameElement) {
          loadPage(one);
        } else {
          one.src = String(one.getAttribute("src"));
        }
      }
    },
  };
}
