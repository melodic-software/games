import { make, type OwnIcon } from "@melodic-software/design-system";

import { quietButton } from "../keys.ts";
import type { PanelPart, Tool } from "../slice.ts";
import { word } from "../strings.ts";

const more: OwnIcon = {
  name: "more",
  lines:
    "M2.9 8a.6.6 0 1 0 1.2 0 .6.6 0 1 0-1.2 0M7.4 8a.6.6 0 1 0 1.2 0 .6.6 0 1 0-1.2 0M11.9 8a.6.6 0 1 0 1.2 0 .6.6 0 1 0-1.2 0",
};
type Names = readonly Tool["name"][];

export function offeredTools(parts: readonly PanelPart[]) {
  const keys = parts.flatMap((part) => (part.tools ? [{ ...part, tools: part.tools }] : []));
  let offered: Names = [];
  let isOpen = false;
  const all = quietButton(
    {
      words: "",
      icon: more,
      class: "collapse",
      name: word("panel.allTools"),
      help: word("panel.allToolsHelp"),
    },
    () => setOpen(!isOpen),
  );
  all.append(make("span", { class: "tool-words" }, word("panel.allTools")));
  keys.at(-1)?.node.after(all);
  const placeOf = ({ tools }: { readonly tools: Names }): number => {
    const place = offered.findIndex((name) => tools.includes(name));
    return place < 0 ? offered.length : place;
  };
  const isOffered = (key: (typeof keys)[number]): boolean => placeOf(key) < offered.length;

  function setOpen(next: boolean): void {
    isOpen = next;
    const isLimited = keys.some(isOffered) && !keys.every(isOffered);
    const { activeElement } = all.getRootNode() as ShadowRoot;
    for (const key of keys) {
      const { node } = key;
      node.hidden = isLimited && !isOpen && !isOffered(key);
      if (node.hidden && node.contains(activeElement)) {
        all.focus();
      }
    }
    all.hidden = !isLimited;
    all.ariaExpanded = String(isOpen);
  }
  setOpen(false);
  return {
    offer(names: Names = []): void {
      if (names.join() === offered.join()) {
        return;
      }
      offered = names;
      for (const { prefer } of keys) {
        prefer?.(names);
      }
      const inOrder = keys.toSorted((one, other) => placeOf(one) - placeOf(other));
      all.before(...inOrder.map(({ node }) => node));
      setOpen(false);
    },
    show(tool: Tool["name"] | undefined): void {
      if (
        tool !== undefined &&
        keys.some(({ node, tools }) => node.hidden && tools.includes(tool))
      ) {
        setOpen(true);
      }
    },
  };
}
