import type { Person } from "./person.ts";

export const longerThanAnyWait = 1800;
export const seenTooltip = (person: Person): Promise<string> =>
  person.look((root) =>
    [...root.querySelectorAll(".tip:popover-open :is(.tip-name span, .tip-description)")]
      .filter((one) => one.checkVisibility())
      .map(({ textContent }) => textContent)
      .join(": "),
  );
