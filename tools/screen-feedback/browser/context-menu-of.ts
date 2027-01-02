import type { MenuRow } from "@melodic-software/design-system";

import type { ContextAction, ContextThing } from "./slice.ts";

const sections: readonly ContextAction["section"][] = ["open", "change", "remove"];

export const contextMenuOf = (
  about: ContextThing["about"],
  id: string,
  target?: ContextThing["target"],
) => ({ "data-context-menu": about, "data-context-id": id, "data-context-target": target });
export function thingOf({ dataset }: HTMLElement): ContextThing {
  const { contextMenu: about, contextId: id = "", contextTarget: target } = dataset;
  return { about: about as ContextThing["about"], id, ...(target !== undefined && { target }) };
}

/** The rows of a menu: first what opens something, last what removes it. */
export const rowsFor = (
  actions: readonly ContextAction[],
  ...[thing, view, anchor]: Parameters<ContextAction["rowsOn"]>
): readonly MenuRow[] =>
  sections.flatMap((section) =>
    actions
      .filter((one) => one.section === section && one.about.includes(thing.about))
      .flatMap((one) => one.rowsOn(thing, view, anchor)),
  );
