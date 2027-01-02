import {
  button,
  make,
  openScreen,
  quietButton,
  radioGroup,
  say,
} from "@melodic-software/design-system";
import {
  closest,
  type Lens,
  Looking,
  type Mark,
  PictureTable,
  plainLens,
  repeatLens,
  silhouetteLens,
  squintLens,
} from "@melodic-software/image-comparison";

import { storks } from "./stork.ts";

const styles = new URL("./page.css", import.meta.url).href;
const screen = openScreen({ name: "storks", styles: [styles] });
const verdicts: readonly Mark[] = [
  { icon: "best", words: "The best", tone: "best" },
  { icon: "usable", words: "Usable", tone: "usable" },
  { icon: "no", words: "No", tone: "no" },
];
const marks = new Map<string, Mark>([["B", verdicts[0] as Mark]]);
const aimStep = 0.01;
const closerBy = 2;
let chosen = "B";

const looking = new Looking(screen);
const table = new PictureTable({
  looking,
  choose(name) {
    chosen = name;
    show();
  },
  matched: () => show(),
});
const lenses: readonly Lens[] = [plainLens, squintLens, silhouetteLens, repeatLens];
const help = make("p", { role: "status" });
const choice = radioGroup({
  name: "Way to look",
  options: lenses.map(({ id, words }) => ({ value: id, words })),
  now: plainLens.id,
  choose: (id) => {
    table.wear(lenses.find((lens) => lens.id === id) ?? plainLens);
    show();
  },
});
const bar = make(
  "div",
  { class: "bar panel takes-hands" },
  choice.node,
  ...verdicts.map((mark) =>
    button(
      { words: mark.words, icon: mark.icon },
      () => {
        marks.set(chosen, mark);
        show();
      },
      "small",
    ),
  ),
  make("hr"),
  quietButton({ words: "Closer", icon: "search" }, () => looking.zoomAt(closerBy)),
  quietButton({ words: "Whole", icon: "back" }, () => looking.showWhole()),
  quietButton({ words: "Same spot", shortcut: "M", icon: "spot" }, startMatching),
  help,
);
screen.add(table.node, bar);

function startMatching(): void {
  table.startMatching();
  show();
}
const matchKeys = { group: "Same spot", isReady: () => table.matching !== undefined };
screen.listen([
  { group: "Same spot", keys: ["m"], shown: "M", does: "Start", press: startMatching },
  {
    ...matchKeys,
    keys: ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"],
    shown: "← → ↑ ↓",
    does: "Move the ring",
    repeats: true,
    press({ key }) {
      const across = Number(key === "ArrowRight") - Number(key === "ArrowLeft");
      const down = Number(key === "ArrowDown") - Number(key === "ArrowUp");
      table.aimBy(across * aimStep, down * aimStep);
    },
  },
  {
    ...matchKeys,
    keys: ["Enter"],
    shown: "Enter",
    does: "Take the spot in the ring",
    press: () => table.takeAim(),
  },
]);

function show(): void {
  table.show({ names: storks.map(({ name }) => name), chosen, marks });
  say(
    help,
    table.matching
      ? `Click the eye of ${table.matching}, or take it with the arrows and Enter`
      : table.lens.help,
  );
}
looking.onChange(({ zoom }) => bar.toggleAttribute("data-closest", zoom >= closest));

await screen.ready;
table.hang("storks", storks);
show();
