import type { Settings } from "#core/answering.ts";
import type { FeedbackRequest } from "#core/generated/feedback-request.ts";

/** The values of a request on the page, and the page as it is without them. */
export interface PageTrial {
  readonly isOn: boolean;
  show(request: FeedbackRequest, settings: Settings): void;
  putBack(): void;
  /** Changes when the page itself changes its theme, and not with a value of the trial. */
  themeOfPage(): string;
  /** Reads the page as it is without the trial. Nobody sees it, and no transition starts. */
  without<Seen>(read: () => Seen): Seen;
}

export function openPageTrial(): PageTrial {
  const before = new Map<string, string | null>();
  const isProperty = (css: string): boolean => css.startsWith("--");
  const now = (css: string): string | null =>
    isProperty(css)
      ? document.documentElement.style.getPropertyValue(css)
      : document.documentElement.getAttribute(css);

  function set(css: string, value: string | null): void {
    const { documentElement: page } = document;
    if (now(css) === value) {
      return;
    }
    if (isProperty(css)) {
      page.style.setProperty(css, value);
    } else if (value === null) {
      page.removeAttribute(css);
    } else {
      page.setAttribute(css, value);
    }
  }

  return {
    get isOn() {
      return before.size > 0;
    },
    themeOfPage() {
      const { documentElement: page, body } = document;
      const own = [...page.attributes].filter(({ name }) => name !== "style" && !before.has(name));
      return JSON.stringify([
        document.readyState,
        matchMedia("(prefers-color-scheme: dark)").matches,
        [...own, ...(body?.attributes ?? [])].map(({ name, value }) => [name, value]),
        [...page.style]
          .filter((css) => !before.has(css))
          .map((css) => [css, page.style.getPropertyValue(css)]),
        [...document.styleSheets].map(({ href, disabled }) => [href, disabled]),
      ]);
    },
    without(read) {
      const tried = [...before.keys()].map((css) => [css, now(css)] as const);
      const still = new CSSStyleSheet();
      still.replaceSync("*, ::before, ::after { transition: none !important }");
      document.adoptedStyleSheets.push(still);
      try {
        for (const [css, value] of before) {
          set(css, value);
        }
        return read();
      } finally {
        for (const [css, value] of tried) {
          set(css, value);
        }
        document.documentElement.getBoundingClientRect();
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== still);
      }
    },
    show({ values = {} }: FeedbackRequest, settings: Settings): void {
      for (const [id, value] of Object.entries(values)) {
        const setting = String(settings[id] ?? value.start);
        const hasUnit = value.kind === "number" && isProperty(value.css);
        if (!before.has(value.css)) {
          before.set(value.css, now(value.css));
        }
        set(value.css, hasUnit ? setting + value.unit : setting);
      }
    },
    putBack(): void {
      for (const [css, value] of before) {
        set(css, value);
      }
      before.clear();
    },
  };
}
