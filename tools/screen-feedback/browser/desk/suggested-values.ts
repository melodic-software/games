import { make, say } from "@melodic-software/design-system";

import { valueChangesOf, withValueChanges } from "../../core/value-changes.ts";
import { quietButton } from "../keys.ts";
import { valueChangesInWords } from "../said-in.ts";
import type { Drafts } from "../slice.ts";
import { word } from "../strings.ts";

export function suggestedValues(drafts: Drafts) {
  const words = make("p", {});
  const remove = quietButton({ words: "", icon: "close", name: word("values.remove") }, () => {
    const { item } = drafts.now() ?? {};
    if (item?.motivation === "commenting") {
      drafts.revise(withValueChanges(item, []));
    }
  });
  const node = make("div", { class: "suggested-values" }, words, remove);
  return {
    node,
    show(): void {
      const { item } = drafts.now() ?? {};
      node.hidden = !item || valueChangesOf(item).length === 0;
      say(words, item ? valueChangesInWords(item) : "");
    },
  };
}
