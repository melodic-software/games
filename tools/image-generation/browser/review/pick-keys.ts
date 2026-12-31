import {
  type HelpRow,
  type KeyAction,
  keyHelp,
  type PartsScreen,
} from "@melodic-software/design-system";

import { mostPictures } from "./messages.ts";
import type { Judging } from "./session.ts";
import { letterOf, word } from "./strings.ts";

interface KeySources {
  readonly screen: PartsScreen;
  readonly judging: Judging;
  readonly rowKeys: readonly KeyAction[];
  readonly toolKeys: readonly KeyAction[];
  readonly matchingKeys: readonly KeyAction[];
  readonly openAsked: () => void;
  readonly toggleControls: () => void;
  readonly isOpen: () => boolean;
}

const letters = Array.from({ length: mostPictures }, (_none, index) =>
  letterOf(index).toLowerCase(),
);
const group = word("keys.choose");
const mouse = word("keys.mouse");
const byMouse: readonly HelpRow[] = [
  { group: mouse, shown: word("keys.mouse.click"), does: word("keys.mouse.choose") },
  { group: mouse, shown: word("keys.mouse.double"), does: word("keys.mouse.closerOrWhole") },
  { group: mouse, shown: word("keys.mouse.wheel"), does: word("keys.look.closer") },
  { group: mouse, shown: word("keys.mouse.drag"), does: word("keys.look.move") },
];

export function openPickKeys({
  screen,
  judging,
  rowKeys,
  toolKeys,
  matchingKeys,
  openAsked,
  toggleControls,
  isOpen,
}: KeySources) {
  const keys: readonly KeyAction[] = [
    ...matchingKeys,
    ...rowKeys,
    {
      keys: letters,
      shown: word("key.letters"),
      does: word("keys.choose.letter"),
      group,
      press: ({ key }) => judging.goLetter(key.toUpperCase()),
    },
    {
      keys: ["ArrowLeft", "ArrowRight"],
      shown: word("key.sideways"),
      does: word("keys.choose.beside"),
      group,
      press: ({ key }) => judging.goBy(key === "ArrowLeft" ? -1 : 1),
    },
    { keys: ["r"], shown: "R", does: word("keys.choose.asked"), group, press: openAsked },
    { keys: ["v"], shown: "V", does: word("keys.choose.controls"), group, press: toggleControls },
    ...toolKeys,
  ];
  const help = keyHelp({ actions: keys, comfort: screen.comfort, also: byMouse });
  const all: readonly KeyAction[] = [
    ...keys,
    { keys: ["?"], shown: "?", does: word("keys.choose.keys"), group, press: help.open },
  ];
  const dispose = screen.listen(
    all.map((action) => ({
      ...action,
      isReady: () => isOpen() && (action.isReady?.() ?? true),
    })),
  );
  return { helpNode: help.node, openHelp: help.open, dispose };
}
