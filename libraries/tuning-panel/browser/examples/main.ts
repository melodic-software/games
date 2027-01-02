import { keyHelp, make, openScreen, quietButton, windowBox } from "@melodic-software/design-system";
import {
  openValuePanel,
  readShort,
  type SetStore,
  ValueBook,
  type Values,
  valueRow,
} from "@melodic-software/tuning-panel";
import { kites, paint, sky } from "@melodic-software/tuning-values/fixture-values.ts";

import { kiteBox, paintKite, paintSky, settingsOf } from "./kite-drawing.ts";

const shareAcrossWindow = { alone: 0.36, setA: 0.22, setB: 0.5 };

const canvas = make("canvas");
const styles = new URL("./page.css", import.meta.url).href;
const screen = openScreen({ name: "kites", styles: [styles] });
let isBoth = false;

const picture = screen.drawing(() => {
  canvas.width = innerWidth * devicePixelRatio;
  canvas.height = innerHeight * devicePixelRatio;
  const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
  pen.scale(devicePixelRatio, devicePixelRatio);
  paintSky(pen, Number(day.now(light)));
  const settings = (slot?: "A" | "B") =>
    settingsOf(panel.valuesOf("kites", slot), panel.valuesOf("paint", slot));
  if (isBoth) {
    paintKite(pen, settings("A"), shareAcrossWindow.setA);
    paintKite(pen, settings("B"), shareAcrossWindow.setB);
  } else {
    paintKite(pen, settings(), shareAcrossWindow.alone);
  }
});

const saved = new Map<string, { name: string; values: Values }[]>();
const store: SetStore = {
  longestName: 40,
  list: async (subject) => saved.get(subject) ?? [],
  async save(subject, set) {
    saved.set(subject, [...(saved.get(subject) ?? []), set]);
  },
};
const panel = openValuePanel(screen, {
  lists: [kites, paint],
  changed: () => picture.wish(),
  store,
  showBoth(_subject, isOn) {
    isBoth = isOn;
    picture.wish();
  },
  room: () => ({ ...windowBox(), bottom: bar.getBoundingClientRect().top }),
});

const day = new ValueBook([sky]);
const light = { subject: "sky", id: "light" };
const row = valueRow(screen, { book: day, spot: light, hasEnds: true });
const told = make("p", { role: "status" });
const showDay = (): void => {
  row.show();
  told.textContent = `The sun gives ${readShort(sky.values.light, day.now(light))}`;
  picture.wish();
};
day.onChange(showDay);

const help = keyHelp({ actions: panel.keys, comfort: screen.comfort, also: panel.also });
const showTails = (): void =>
  panel.showPart({ title: "Sail and tail", subject: "kites", ids: ["billow", "tails"] }, [
    kiteBox(shareAcrossWindow.alone),
  ]);
const bar = make(
  "div",
  { class: "bar panel takes-hands" },
  quietButton({ words: "All values", shortcut: "V", icon: "sliders" }, () => panel.open()),
  quietButton({ words: "Sail and tail", icon: "spot" }, showTails),
  quietButton({ words: "Keyboard shortcuts", icon: "keys" }, () => help.open()),
);
screen.add(
  canvas,
  make("section", { class: "day panel takes-hands" }, row.node, told),
  bar,
  help.node,
);
screen.listen(panel.keys);

await screen.ready;
showDay();
addEventListener("resize", () => picture.wish());
