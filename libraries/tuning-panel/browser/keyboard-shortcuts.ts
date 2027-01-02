import type { HelpRow, KeyAction } from "@melodic-software/design-system";

import { word } from "./strings.ts";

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

interface DeedsOnSlots {
  readonly isReady?: () => boolean;
  readonly compare: () => void;
  readonly peek: (isHeld: boolean) => void;
  readonly both: (() => void) | undefined;
}
interface Deeds extends Omit<DeedsOnSlots, "isReady"> {
  readonly isOpen: () => boolean;
  readonly openAll: () => void;
  readonly find: () => void;
  readonly stepBack: () => void;
  readonly goBy: (steps: number) => void;
  readonly save: (() => void) | undefined;
}

export const findKey = ({ find }: PanelKeys, press: () => void): KeyAction => ({
  keys: [find],
  shown: find,
  does: word("values.find"),
  group: word("values.title"),
  press,
});

export function keysOfSlots(keys: PanelKeys, deeds: DeedsOnSlots): readonly KeyAction[] {
  const { isReady = () => true, compare, peek, both } = deeds;
  const group = word("compare.title");
  return [
    {
      keys: [keys.compare],
      shown: keys.compare.toUpperCase(),
      does: word("compare.two"),
      group,
      isReady,
      press: compare,
    },
    {
      keys: [keys.other],
      shown: keys.other.toUpperCase(),
      does: word("press.other"),
      group,
      isReady,
      press: () => peek(true),
      letGo: () => peek(false),
    },
    ...(both
      ? [
          {
            keys: [keys.both],
            shown: keys.both.toUpperCase(),
            does: word("press.both"),
            group,
            isReady,
            press: both,
          },
        ]
      : []),
  ];
}

export function panelKeys(keys: PanelKeys, deeds: Deeds): readonly KeyAction[] {
  const { isOpen: isReady, save } = deeds;
  const all = word("values.title");
  return [
    {
      keys: [keys.open],
      shown: keys.open.toUpperCase(),
      does: word("press.open"),
      group: all,
      press: deeds.openAll,
    },
    findKey(keys, deeds.find),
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
    ...keysOfSlots(keys, { ...deeds, isReady }),
  ];
}
