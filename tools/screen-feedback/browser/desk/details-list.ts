import { isEnterToSend, make } from "@melodic-software/design-system";

import {
  type DetailName,
  type Details,
  detailNames,
  detailsOf,
  type LeftOut,
  withDetail,
  withoutDetail,
} from "../../core/details.ts";
import type { Breadcrumb } from "../../core/recent.ts";
import schema from "../../schemas/feedback-settings.schema.json" with { type: "json" };
import { asControl } from "../controls.ts";
import { quietButton } from "../keys.ts";
import { nameOfPage, nameOfThing } from "../name-of-mark.ts";
import type { Drafts } from "../slice.ts";
import { word } from "../strings.ts";

interface Line {
  readonly at?: string;
  readonly words: string;
}

export function detailsList(drafts: Drafts, send: () => Promise<void>) {
  const leftOut = new Map<string, LeftOut>();
  const changes = new Map<DetailName, HTMLElement>();
  let isOpen = false;
  let shown = "";
  const node = asControl("details", make("div", { class: "details", tabindex: -1 }));
  const about = { words: word("details.title"), name: word("details.name") };
  const collapse = quietButton({ ...about, icon: "down", class: "collapse" }, () => {
    isOpen = !isOpen;
    show();
    if (isOpen) {
      node.querySelector("li")?.scrollIntoView({ block: "nearest" });
    }
  });
  const key = asControl("details", collapse);
  function sendByKey(event: KeyboardEvent): void {
    if (isEnterToSend(event) && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void send();
    }
  }
  key.addEventListener("keydown", sendByKey);
  node.addEventListener("keydown", sendByKey);
  const placeOf = (id: string, name: DetailName): string => `${id} ${name}`;

  function leaveOut(name: DetailName): void {
    const { item } = drafts.now() ?? {};
    if (item) {
      const without = withoutDetail(item, name);
      leftOut.set(placeOf(item.id, name), without.leftOut);
      drafts.revise(without.item);
      changes.get(name)?.focus();
    }
  }
  function putBack(name: DetailName): void {
    const { item } = drafts.now() ?? {};
    const before = item && leftOut.get(placeOf(item.id, name));
    if (item && before) {
      leftOut.delete(placeOf(item.id, name));
      drafts.revise(withDetail(item, before));
      changes.get(name)?.focus();
    }
  }
  function draw(name: DetailName, lines: readonly Line[], isOut: boolean): HTMLElement {
    const title = titleOf(name);
    const change = isOut
      ? quietButton(
          { words: word("details.putBack"), name: word("details.putBackName", { title }) },
          () => putBack(name),
        )
      : quietButton(
          { words: word("details.leaveOut"), name: word("details.leaveOutName", { title }) },
          () => leaveOut(name),
        );
    changes.set(name, change);
    return make(
      "section",
      { class: isOut ? "detail out" : "detail" },
      make("div", { class: "detail-head" }, make("h3", {}, title), change),
      isOut
        ? undefined
        : make(
            "ul",
            {},
            ...lines.map(({ at, words }) =>
              make("li", {}, at ? make("time", {}, timeOf(at)) : undefined, words),
            ),
          ),
    );
  }

  function show(): void {
    const { item } = drafts.now() ?? {};
    const details = item ? detailsOf(item) : {};
    const rows = detailNames.flatMap((name) => {
      const lines = linesOf(details, name);
      const isOut = item !== undefined && leftOut.has(placeOf(item.id, name));
      return lines.length > 0 || isOut ? [{ name, lines, isOut }] : [];
    });
    key.hidden = rows.length === 0;
    key.ariaExpanded = String(isOpen);
    node.hidden = key.hidden || !isOpen;
    const next = node.hidden ? "" : JSON.stringify(rows);
    if (next !== shown) {
      shown = next;
      node.replaceChildren(
        ...(node.hidden ? [] : rows.map(({ name, lines, isOut }) => draw(name, lines, isOut))),
      );
    }
  }
  return { key, node, show };
}

const titleOf = (name: DetailName): string =>
  name === "pageState" ? word("details.pageState") : schema.properties[name].title;
const timeOf = (at: string): string => new Date(at).toLocaleTimeString();

function linesOf(details: Details, name: DetailName): Line[] {
  switch (name) {
    case "breadcrumbs":
      return (details.breadcrumbs ?? [])
        .map((one) => ({ at: one.at, words: breadcrumbInWords(one) }))
        .toReversed();
    case "pageErrors":
      return (details.pageErrors ?? [])
        .map(({ at, message }) => ({ at, words: message }))
        .toReversed();
    case "failedRequests":
      return (details.failedRequests ?? [])
        .map(({ at, method, url, status }) => ({
          at,
          words: `${method} ${nameOfPage(url)} ${status ?? word("details.noAnswer")}`,
        }))
        .toReversed();
    case "browser":
      return browserInWords(details.browser);
    case "pageState":
      return details.pageState ? [{ words: details.pageState.description }] : [];
  }
}
function browserInWords(browser: Details["browser"]): Line[] {
  if (!browser) {
    return [];
  }
  const { name, platform, language, colorScheme, zoom, reducedMotion, graphics } = browser;
  const words = [
    name,
    platform,
    language,
    word(`details.${colorScheme}`),
    ...(zoom === undefined ? [] : [word("details.zoom", { percent: zoom })]),
    ...(reducedMotion ? [word("details.reducedMotion")] : []),
    ...(graphics === undefined ? [] : [graphics]),
  ];
  return [{ words: words.join(" · ") }];
}
function breadcrumbInWords(breadcrumb: Breadcrumb): string {
  switch (breadcrumb.action) {
    case "open":
      return word("details.open", { url: nameOfPage(breadcrumb.url) });
    case "click":
      return word("details.click", { name: nameOfThing(breadcrumb.on) });
    case "type":
      return word("details.type", { name: nameOfThing(breadcrumb.on) });
    case "choose": {
      const name = nameOfThing(breadcrumb.on);
      return breadcrumb.option === undefined
        ? word("details.change", { name })
        : word("details.choose", { name, option: breadcrumb.option });
    }
    case "drag":
      return word("details.drag", {
        name: nameOfThing(breadcrumb.on),
        to: nameOfThing(breadcrumb.to),
      });
    case "key":
      return word("details.key", { key: breadcrumb.key });
  }
}
