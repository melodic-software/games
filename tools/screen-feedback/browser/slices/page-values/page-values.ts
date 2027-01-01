import { make, say } from "@melodic-software/design-system";

import { changesIn, withValueChanges } from "#core/value-changes.ts";

import { commentOnPage } from "../../comment-on-page.ts";
import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";
import { valueList } from "../../value-list.ts";

export const pageValues: PanelSlice = ({ screen, page, drafts, openWindow }) => {
  const help = make("p", { class: "settings-help", role: "status" });
  function set(id: string, to: Parameters<typeof page.setValue>[1]): void {
    page.setValue(id, to);
    show();
  }
  const list = valueList({
    screen,
    explain: help,
    set,
    reset(id) {
      const value = page.values()?.values[id];
      if (value) {
        set(id, value.start);
      }
    },
  });
  const suggest = quietKey(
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
  const node = make(
    "section",
    { class: "settings", "aria-label": word("values.title") },
    list.node,
    make("footer", { class: "settings-foot" }, help, suggest),
  );
  function show(): void {
    const values = node.hidden ? undefined : page.values();
    if (values) {
      list.show(values);
      suggest.disabled = changesIn(values).length === 0;
    }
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
    opened() {
      say(help, word("values.help"));
      show();
    },
    show,
  };
};
