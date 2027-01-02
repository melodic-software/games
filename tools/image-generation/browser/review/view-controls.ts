import {
  button,
  type KeyAction,
  make,
  type RadioGroup,
  radioGroup,
  say,
  thumbwheel,
} from "@melodic-software/design-system";
import {
  closest,
  type Lens,
  type Looking,
  type PictureTable,
} from "@melodic-software/image-comparison";

import { word } from "./strings.ts";

interface Given {
  readonly table: PictureTable;
  readonly looking: Looking;
  readonly counted: () => void;
  readonly tell: (words: string) => void;
}

const ribsPerDouble = 12;
const ribsAcross = 26;
const ribsPerKey = 3;
const ribsToTheEnd = 99;
const zoomMarks = [1, 2, 4, 8];
const nearer = 1.35;
const besideEachOther = 2;
const helpMilliseconds = 3000;
const panStep = 0.12;
const aimStep = 0.02;
const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
const group = word("keys.look");

const directionOf = (key: string) => ({
  across: Number(key === "ArrowRight") - Number(key === "ArrowLeft"),
  down: Number(key === "ArrowDown") - Number(key === "ArrowUp"),
});

/** How the pictures are looked at: through which lens, how many at once, and from how near. */
export function lookingTools({ table, looking, counted, tell }: Given) {
  let wanted = 1;
  let onTable = 1;
  let lenses: readonly Lens[] = [];
  let counts: readonly { readonly value: string; readonly words: string }[] = [];
  let lensRadioGroup: RadioGroup<string> | undefined;
  let countRadioGroup: RadioGroup<string> | undefined;
  let fading: ReturnType<typeof setTimeout> | undefined;
  const lensSlot = make("div");
  const countSlot = make("div");
  const help = make("p", { class: "notice lens-help", role: "status", hidden: true });
  const zoom = thumbwheel({
    name: word("look.zoom"),
    ribsAcross,
    keys: {
      ArrowRight: ribsPerKey,
      ArrowUp: ribsPerKey,
      ArrowLeft: -ribsPerKey,
      ArrowDown: -ribsPerKey,
      Home: -ribsToTheEnd,
      End: ribsToTheEnd,
    },
    turn: (ribs) => looking.zoomAt(2 ** (ribs / ribsPerDouble)),
  });
  const zoomWords = make("span", { class: "zoom-words figures" });
  const whole = button(
    { words: word("look.fit"), shortcut: "0" },
    () => looking.showWhole(),
    "small",
  );
  const match = button({ words: word("look.match"), shortcut: "M" }, toggleMatching, "small");
  match.title = word("look.match.help");

  const stopLooking = looking.onChange(({ zoom: near }) => {
    const times = near.toFixed(1);
    say(zoomWords, `${times}×`);
    whole.disabled = looking.isWhole;
    zoom.show({
      place: Math.log2(near) * ribsPerDouble,
      first: 0,
      last: Math.log2(closest) * ribsPerDouble,
      words: word("look.zoomTimes", { times }),
      marks: zoomMarks.map((mark) => ({ at: Math.log2(mark) * ribsPerDouble })),
    });
  });

  function explain(words: string): void {
    clearTimeout(fading);
    say(help, words);
    help.hidden = words === "";
    fading = setTimeout(() => {
      help.hidden = true;
    }, helpMilliseconds);
  }
  function wear(id: string): void {
    const lens = lenses.find((one) => one.id === id);
    if (lens) {
      table.stopMatching();
      table.wear(lens);
      lensRadioGroup?.show(id);
      match.disabled = lens.turns ?? false;
      showMatching();
      explain(lens === lenses[0] ? "" : lens.help);
    }
  }
  function wearNext(): void {
    const place = lenses.findIndex(({ id }) => id === table.lens.id);
    wear(lenses[(place + 1) % lenses.length]?.id ?? "");
  }
  function want(count: number): void {
    wanted = count;
    table.stopMatching();
    showMatching();
    counted();
  }
  function wantNext(): void {
    const place = counts.findIndex(({ value }) => value === `${onTable}`);
    want(Number(counts[(place + 1) % counts.length]?.value ?? 1));
  }
  function toggleMatching(): void {
    if (table.matching || table.isMatched) {
      table.stopMatching();
    } else {
      table.startMatching();
    }
    showMatching();
  }
  function showMatching(): void {
    const { matching } = table;
    match.setAttribute("aria-pressed", String(matching !== undefined || table.isMatched));
    tell(matching ? word("look.matching", { letter: matching }) : "");
  }

  const isMatching = (): boolean => table.matching !== undefined;
  const matchingKeys: readonly KeyAction[] = [
    {
      keys: arrows,
      shown: word("key.arrows"),
      does: word("keys.look.point"),
      group,
      isReady: isMatching,
      repeats: true,
      press: ({ key }) => {
        const { across, down } = directionOf(key);
        table.aimBy(across * aimStep, down * aimStep);
      },
    },
    {
      keys: ["Enter"],
      shown: word("key.enter"),
      does: word("keys.look.take"),
      group,
      isReady: isMatching,
      press: () => table.takeAim(),
    },
    {
      keys: ["Escape"],
      shown: word("key.escape"),
      does: word("keys.look.stop"),
      group,
      isReady: isMatching,
      press: toggleMatching,
    },
  ];
  const keys: readonly KeyAction[] = [
    { keys: ["l"], shown: "L", does: word("keys.look.lens"), group, press: wearNext },
    { keys: ["s"], shown: "S", does: word("keys.look.count"), group, press: wantNext },
    {
      keys: ["m"],
      shown: "M",
      does: word("keys.look.match"),
      group,
      isReady: () => !match.disabled,
      press: toggleMatching,
    },
    {
      keys: ["+", "="],
      shown: "+",
      does: word("keys.look.closer"),
      group,
      repeats: true,
      press: () => looking.zoomAt(nearer),
    },
    {
      keys: ["-"],
      shown: "−",
      does: word("keys.look.further"),
      group,
      repeats: true,
      press: () => looking.zoomAt(1 / nearer),
    },
    {
      keys: ["0"],
      shown: "0",
      does: word("keys.look.whole"),
      group,
      press: () => looking.showWhole(),
    },
    {
      keys: arrows.map((key) => `Shift+${key}`),
      shown: word("key.shiftArrows"),
      does: word("keys.look.move"),
      group,
      repeats: true,
      press: ({ key }) => {
        const { across, down } = directionOf(key);
        looking.slide(across * panStep, down * panStep);
      },
    },
  ];
  return {
    node: make(
      "section",
      { class: "looking", "aria-label": word("look.title") },
      make("div", { class: "lens-place" }, lensSlot, help),
      countSlot,
      match,
      make("div", { class: "zoom" }, zoom.node, zoomWords, whole),
    ),
    dispose(): void {
      clearTimeout(fading);
      stopLooking();
      zoom.dispose();
    },
    matchingKeys,
    keys,
    showMatching,
    get wanted() {
      return wanted;
    },
    showCount(count: number): void {
      onTable = count;
      countRadioGroup?.show(`${count}`);
    },
    meet(pictures: number, given: readonly Lens[]): void {
      lenses = given;
      wanted = pictures;
      counts = [
        { value: "1", words: word("look.one") },
        ...(pictures > besideEachOther
          ? [{ value: `${besideEachOther}`, words: word("look.two") }]
          : []),
        ...(pictures > 1 ? [{ value: `${pictures}`, words: word("look.all") }] : []),
      ];
      countRadioGroup = radioGroup({
        name: word("look.howMany"),
        now: `${pictures}`,
        options: counts,
        choose: (value) => want(Number(value)),
      });
      const [first] = lenses;
      lensRadioGroup = radioGroup({
        name: word("look.what"),
        now: first?.id ?? "",
        options: lenses.map(({ id, words }) => ({ value: id, words })),
        choose: wear,
      });
      countSlot.replaceChildren(countRadioGroup.node);
      lensSlot.replaceChildren(lensRadioGroup.node);
      wear(first?.id ?? "");
    },
  };
}
