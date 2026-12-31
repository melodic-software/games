import type { Settings } from "#core/answering.ts";
import type { FeedbackRequest } from "#core/generated/feedback-request.ts";

export function showOnPage({ values = {} }: FeedbackRequest, settings: Settings): void {
  const { documentElement: page } = document;
  for (const [id, value] of Object.entries(values)) {
    const setting = String(settings[id] ?? value.start);
    if (!value.css.startsWith("--")) {
      if (page.getAttribute(value.css) !== setting) {
        page.setAttribute(value.css, setting);
      }
      continue;
    }
    const written = value.kind === "number" ? setting + value.unit : setting;
    if (page.style.getPropertyValue(value.css) !== written) {
      page.style.setProperty(value.css, written);
    }
  }
}
