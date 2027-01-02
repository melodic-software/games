import type { MenuRow } from "@melodic-software/design-system";

import type { ContextAction } from "./slice.ts";

const sections: readonly ContextAction["section"][] = ["open", "change", "remove"];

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
