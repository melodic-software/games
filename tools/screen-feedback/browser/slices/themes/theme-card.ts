import { make } from "@melodic-software/design-system";

import { declarationsOf, lookOn } from "#core/look.ts";
import { type ThemeOnShelf, valuesAtStart } from "#core/settings.ts";
import type { PageSeen } from "#core/theme-colors.ts";

import { quietButton } from "../../keys.ts";
import { word } from "../../strings.ts";

function sampleOf({ values }: ThemeOnShelf, page: PageSeen): HTMLElement {
  const { "--larger": _sameSizeForAll, ...lines } = lookOn(page, { ...valuesAtStart, ...values });
  const sample = make(
    "span",
    { class: "theme-sample sample wears-theme", "aria-hidden": "true" },
    make(
      "span",
      { class: "theme-sample-line" },
      make("span", { class: "badge number" }, "2"),
      make("strong", {}, word("themes.sampleComment")),
      make("span", { class: "theme-sample-state" }, word("status.question")),
    ),
    make("span", { class: "theme-sample-question" }, word("themes.sampleQuestion")),
    make("span", { class: "theme-sample-field" }, word("themes.sampleReply")),
    make(
      "span",
      { class: "theme-sample-line" },
      make("span", { class: "button small" }, make("span", {}, word("editor.add"))),
      make("span", { class: "button small go" }, make("span", {}, word("themes.sampleKey"))),
    ),
  );
  sample.style.cssText = declarationsOf(lines);
  return sample;
}

interface Given {
  readonly page: PageSeen;
  readonly choose: () => void;
  readonly offer: (beside: HTMLElement) => void;
}
export function themeCard(theme: ThemeOnShelf, { page, choose, offer }: Given) {
  const { name } = theme;
  const use = word("themes.use", { name });
  const key = make(
    "button",
    {
      type: "button",
      class: "theme-key",
      title: use,
      "aria-label": use,
      "aria-pressed": "false",
      onclick: choose,
    },
    sampleOf(theme, page),
    make("span", { class: "theme-name" }, name),
  );
  const more = quietButton(
    {
      words: "",
      icon: { name: "more", lines: "M3 8h.1M8 8h.1M13 8h.1" },
      name: word("themes.more", { name }),
    },
    () => offer(more),
  );
  return { name, key, node: make("li", { class: "theme-card" }, key, more) };
}
