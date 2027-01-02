import { make } from "@melodic-software/design-system";
import { type ValueEditor, valueEditor } from "@melodic-software/tuning-panel";
import type { Values } from "@melodic-software/tuning-values/value.ts";

import { changesIn, withValueChanges } from "#core/value-changes.ts";

import { quietButton } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { commentOnPage } from "../../surface/describe.ts";

const withoutNow = ({ values, ...list }: Values): string =>
  JSON.stringify([list, Object.entries(values).map(([id, { now: _, ...value }]) => [id, value])]);

export const pageValues: PanelSlice = ({ screen, page, drafts, openWindow }) => {
  screen.wear(new URL("../../value-rows.css", import.meta.url).href);
  let shown: Values | undefined;
  let editor: ValueEditor | undefined;
  let isHearing = false;

  function changed({ values }: Values): void {
    const moved = Object.entries(values).filter(([id, { now }]) => shown?.values[id]?.now !== now);
    if (isHearing || moved.length === 0) {
      return;
    }
    for (const [id, { now }] of moved) {
      page.setValue(id, now);
    }
    queueMicrotask(show);
  }
  const suggest = quietButton(
    { words: word("values.suggest"), icon: "comment", help: word("values.suggestHelp") },
    () => {
      const values = page.values();
      const { item } = drafts.now() ?? {};
      const comment = item?.motivation === "commenting" ? item : undefined;
      if (values) {
        const suggesting = withValueChanges(comment ?? commentOnPage(), changesIn(values));
        openWindow();
        if (comment) {
          drafts.revise(suggesting);
        } else {
          drafts.begin({ item: suggesting });
        }
      }
    },
  );
  const body = make("div", { class: "settings-body" });
  const foot = make("footer", { class: "settings-foot" }, suggest);
  const node = make(
    "section",
    { class: "settings", "aria-label": word("values.title") },
    body,
    foot,
  );
  function build(values: Values): ValueEditor {
    const next = valueEditor(screen, {
      lists: [values],
      changed,
      wish: () => editor?.show(),
      startsOpen: () => false,
      advice: word("values.help"),
    });
    body.replaceChildren(next.list.node);
    foot.replaceChildren(next.help, suggest);
    return next;
  }
  function show(): void {
    const values = node.hidden ? undefined : page.values();
    if (!values) {
      return;
    }
    const isBuilt = shown !== undefined && withoutNow(shown) === withoutNow(values);
    shown = values;
    isHearing = true;
    if (isBuilt) {
      editor?.state.book.follow(values);
    } else {
      editor = build(values);
    }
    isHearing = false;
    editor?.show();
    suggest.disabled = changesIn(values).length === 0;
  }
  return {
    node,
    place: "window",
    name: "values",
    icon: "drop",
    title: word("values.title"),
    help: word("values.help"),
    atFirst: "closed",
    isOffered: () => page.offers("values"),
    opened: show,
    show,
  };
};
