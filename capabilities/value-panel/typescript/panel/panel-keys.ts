import type { HelpRow, KeyAction } from "@melodic-software/screen-parts";

import { word } from "../words/own.ts";

/** A game that needs one of these keys itself gives the panel another. */
export interface PanelKeys {
  readonly open: string;
  readonly find: string;
  readonly compare: string;
  readonly other: string;
  readonly both: string;
}
export const usualKeys: PanelKeys = { open: "v", find: "/", compare: "b", other: "x", both: "z" };

const oneValue = word("onOneValue.title");
/** The keys of one value that has the keyboard, for the list of keys. */
export const onOneValue: readonly HelpRow[] = [
  { group: oneValue, shown: word("key.tab"), does: word("onOneValue.next") },
  { group: oneValue, shown: "← →", does: word("onOneValue.lessOrMore") },
  { group: oneValue, shown: word("key.digits"), does: word("onOneValue.type") },
  { group: oneValue, shown: word("key.delete"), does: word("onOneValue.putBack") },
];

interface Deeds {
  readonly isOpen: () => boolean;
  readonly openAll: () => void;
  readonly find: () => void;
  readonly stepBack: () => void;
  readonly goBy: (steps: number) => void;
  readonly save: (() => void) | undefined;
  readonly compare: () => void;
  readonly peek: (isHeld: boolean) => void;
  readonly both: (() => void) | undefined;
}

export function panelKeys(keys: PanelKeys, deeds: Deeds): readonly KeyAction[] {
  const { isOpen: isReady, save, both } = deeds;
  const all = word("values.title");
  const sets = word("sets.compare");
  return [
    {
      keys: [keys.open],
      shown: keys.open.toUpperCase(),
      does: word("press.open"),
      group: all,
      press: deeds.openAll,
    },
    {
      keys: [keys.find],
      shown: keys.find,
      does: word("values.find"),
      group: all,
      press: deeds.find,
    },
    {
      keys: ["Escape"],
      shown: word("key.escape"),
      does: word("press.back"),
      group: all,
      isReady,
      press: deeds.stepBack,
    },
    {
      keys: ["Control+z"],
      repeats: true,
      shown: word("key.control", { key: "Z" }),
      does: word("press.undo"),
      group: all,
      isReady,
      press: () => deeds.goBy(-1),
    },
    {
      keys: ["Control+Shift+z", "Control+y"],
      repeats: true,
      shown: word("key.redo"),
      does: word("press.redo"),
      group: all,
      isReady,
      press: () => deeds.goBy(1),
    },
    ...(save
      ? [
          {
            keys: ["Control+s"],
            shown: word("key.control", { key: "S" }),
            does: word("press.save"),
            group: all,
            isReady,
            press: save,
          },
        ]
      : []),
    {
      keys: [keys.compare],
      shown: keys.compare.toUpperCase(),
      does: word("press.compare"),
      group: sets,
      isReady,
      press: deeds.compare,
    },
    {
      keys: [keys.other],
      shown: keys.other.toUpperCase(),
      does: word("press.other"),
      group: sets,
      isReady,
      press: () => deeds.peek(true),
      letGo: () => deeds.peek(false),
    },
    ...(both
      ? [
          {
            keys: [keys.both],
            shown: keys.both.toUpperCase(),
            does: word("press.both"),
            group: sets,
            isReady,
            press: both,
          },
        ]
      : []),
  ];
}
