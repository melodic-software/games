import type { ToolInPage } from "../../core/wire.ts";

type Root = Document | ShadowRoot;

// Why: a dialog in a private part stands above the page, where the part itself does not hide it.
export const secret = [
  'input[type="password" i]',
  '[autocomplete~="current-password" i]',
  '[autocomplete~="new-password" i]',
  '[autocomplete~="one-time-code" i]',
  '[autocomplete*="cc-" i]',
  "[data-private]",
  "[data-private] *",
].join();
const patienceMilliseconds = 2500;
const patienceForPaintMilliseconds = 100;

export const rootsIn = (root: Root): Root[] => [
  root,
  ...[...root.querySelectorAll("*")].flatMap(({ shadowRoot }) =>
    shadowRoot ? rootsIn(shadowRoot) : [],
  ),
];
const isPainted = (): Promise<unknown> =>
  new Promise((seen) => {
    requestAnimationFrame(() => requestAnimationFrame(seen));
    // Why: the browser draws no pictures of a frame that nobody sees.
    setTimeout(seen, patienceForPaintMilliseconds);
  });

/**
 * Hides what no picture may show. Playwright's screenshot does not do for this: a strict page refuses
 * its style, its masks miss what scrolls or is zoomed, and in a zoomed window it takes only a part.
 */
export function openHiding(): Pick<ToolInPage, "hide" | "show"> {
  const sheet = new CSSStyleSheet();
  let hidden: readonly Root[] = [];
  let patience: ReturnType<typeof setTimeout> | undefined;
  function show(): boolean {
    clearTimeout(patience);
    const wasHidden = hidden.length > 0;
    for (const root of hidden) {
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter((one) => one !== sheet);
    }
    hidden = [];
    return wasHidden;
  }
  return {
    async hide(withMarks) {
      sheet.replaceSync(`${secret} { opacity: 0 !important; transition: none !important }
        [data-screen-feedback] { --in-picture: ${withMarks ? "marks" : "nothing"} !important }`);
      hidden = rootsIn(document);
      for (const root of hidden) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
      // Why: the program can end before it brings all of it back.
      patience = setTimeout(show, patienceMilliseconds);
      await isPainted();
      return true;
    },
    show,
  };
}
