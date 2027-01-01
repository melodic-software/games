import type { Settings } from "#core/answering.ts";
import type { FeedbackRequest } from "#core/generated/feedback-request.ts";

export function valuesOnPage() {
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
