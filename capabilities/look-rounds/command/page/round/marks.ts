import type { IconName } from "@melodic-software/screen-parts";

import type { Verdict } from "../answer/answer.ts";

/** Every letter key of the page. A key that nobody can use in this round is not in its list of keys. */
export const pageKey = {
  write: "W",
  keep: "K",
  play: "P",
  moment: "S",
  today: "T",
  closer: "Z",
  beside: "A",
  start: "O",
  result: "R",
} as const;

/** How each verdict is given and drawn, everywhere on the page. */
export const markOf: Readonly<Record<Verdict, { readonly key: string; readonly icon: IconName }>> =
  {
    yes: { key: "Y", icon: "best" },
    almost: { key: "U", icon: "usable" },
    no: { key: "N", icon: "no" },
  };
