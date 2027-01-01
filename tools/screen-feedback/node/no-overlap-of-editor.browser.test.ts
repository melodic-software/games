import { suite, test } from "node:test";

import {
  assertNothingOverlaps,
  inBrowserForLong,
  type Look,
  windowSizes,
} from "./fixtures/nothing-overlaps.ts";
import type { Person } from "./fixtures/person.ts";

async function openCallout(person: Person): Promise<void> {
  const isBadge = await person.look((root) => {
    const badge = root.querySelector<HTMLElement>(".callout-badge");
    return badge?.hidden === false && badge.ariaExpanded === "false";
  });
  if (isBadge) {
    await person.press("Callout A");
  }
}
async function openEditor(person: Person): Promise<void> {
  await openCallout(person);
  await person.press("Comment on callout A");
  await person.sees("Add");
}
async function closeEditor(person: Person): Promise<void> {
  await person.press("Close");
  await person.seesNoLonger("Add");
}
const looksOfEditor: readonly Look[] = (["Collapse", "Expand"] as const).map((step) => [
  `editor, ${step}`,
  async (person) => {
    await person.press(step);
    await openEditor(person);
  },
  closeEditor,
]);

suite("the open editor lies on no other control", { concurrency: 3 }, () => {
  for (const size of windowSizes) {
    const { width, height } = size;
    test(
      `it leaves the controls beside the callouts in view at ${width} x ${height}`,
      inBrowserForLong,
      () => assertNothingOverlaps(size, () => looksOfEditor),
    );
  }
});
