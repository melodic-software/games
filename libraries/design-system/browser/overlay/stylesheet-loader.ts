import { make } from "../dom/element.ts";
import { colorRule } from "../theme/colors.ts";
import { loadLetters } from "../theme/fonts.ts";
import { partStyles } from "./styles.ts";

const sheetLink = (href: string): HTMLLinkElement => make("link", { rel: "stylesheet", href });

const triesAgainAfterMilliseconds = [300, 1500, 4000];

const loaded = (link: HTMLLinkElement): Promise<void> =>
  new Promise((resolve, reject) => {
    const { href } = link;
    const waits = triesAgainAfterMilliseconds.entries();
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => {
      const { value } = waits.next();
      if (!value) {
        reject(new Error(`${href} did not load.`));
        return;
      }
      const [tried, wait] = value;
      setTimeout(() => {
        link.href = `${href}#again-${tried + 1}`;
      }, wait);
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
