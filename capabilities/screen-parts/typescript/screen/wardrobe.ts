import { colorRule } from "../look/colors.ts";
import { loadLetters } from "../look/letters.ts";
import { partStyles } from "../styles.ts";
import { make } from "./element.ts";

const sheetLink = (href: string): HTMLLinkElement => make("link", { rel: "stylesheet", href });

const loaded = (link: HTMLLinkElement): Promise<void> =>
  new Promise((resolve, reject) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => reject(new Error(`${link.href} did not load.`)), {
      once: true,
    });
  });

/** The styles of one screen. What comes later wins: the colors, the parts, and then the page. */
export function wardrobe(root: ShadowRoot, styles: readonly string[]) {
  const colors = new CSSStyleSheet();
  colors.replaceSync(colorRule(":host"));
  root.adoptedStyleSheets = [colors];
  const parts = partStyles.map(({ href }) => sheetLink(href));
  const own = styles.map(sheetLink);
  root.append(...parts, ...own);
  const waits = [loadLetters(), ...[...parts, ...own].map(loaded)];

  return {
    wear(href: string): void {
      if (parts.every((link) => link.href !== href)) {
        const link = sheetLink(href);
        waits.push(loaded(link));
        parts.at(-1)?.after(link);
        parts.push(link);
      }
    },
    async allOn(): Promise<void> {
      let count: number;
      do {
        count = waits.length;
        await Promise.all(waits);
      } while (count < waits.length);
    },
  };
}
