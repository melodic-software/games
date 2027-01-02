import { make, type RadioGroup, radioGroup } from "@melodic-software/design-system";

import { kindOf, withKind } from "../../core/comment-kind.ts";
import type { CommentKinds } from "../../core/comment-kinds.ts";
import type { Drafts } from "../slice.ts";
import { word } from "../strings.ts";

interface Given {
  readonly drafts: Pick<Drafts, "now" | "revise">;
  readonly kindsNow: () => CommentKinds | undefined;
}

export function kindField({ drafts, kindsNow }: Given) {
  const node = make("div", { class: "kind", hidden: true });
  let drawn = "";
  let choice: RadioGroup<string> | undefined;

  const comment = () => {
    const { item } = drafts.now() ?? {};
    return item?.motivation === "commenting" ? item : undefined;
  };
  function choose(kind: string): void {
    const item = comment();
    if (item) {
      drafts.revise(withKind(item, kind));
    }
  }
  function draw(kinds: CommentKinds): void {
    choice?.dispose();
    choice = radioGroup({
      name: word("editor.kind"),
      options: Object.entries(kinds).map(([value, words]) => ({
        value,
        words,
        help: word("editor.kindHelp", { kind: words }),
      })),
      now: "",
      choose,
      look: "roomy",
    });
    node.replaceChildren(choice.node);
    drawn = JSON.stringify(kinds);
  }
  return {
    node,
    show(): void {
      const [kinds, item] = [kindsNow(), comment()];
      node.hidden = !(kinds && item);
      if (kinds && item) {
        if (JSON.stringify(kinds) !== drawn) {
          draw(kinds);
        }
        choice?.show(kindOf(item) ?? "");
      }
    },
  };
}
