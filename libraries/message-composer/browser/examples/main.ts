import { button, keepDrafts, make, openScreen, setLatched } from "@melodic-software/design-system";
import { type Deliver, openWritingBox, wordsOf } from "@melodic-software/message-composer";

const styles = new URL("./page.css", import.meta.url).href;
const screen = openScreen({ name: "letters", styles: [styles] });
const drafts = keepDrafts("letters ");
const draftName = "to the lighthouse";
const line = { isBroken: false, milliseconds: 400 };

const arrived = make("ul", { class: "arrived glass", "aria-label": "Arrived" });
const seen = new Set<string>();
const deliver: Deliver = async ({ id, words, pictures }) => {
  await new Promise((done) => setTimeout(done, line.milliseconds));
  if (line.isBroken) {
    return "The line is broken.";
  }
  if (!seen.has(id)) {
    seen.add(id);
    const shown = pictures.map((picture) =>
      make("img", { src: URL.createObjectURL(picture), alt: "" }),
    );
    arrived.append(make("li", {}, ...shown, wordsOf({ words, pictures })));
  }
  return undefined;
};
const box = openWritingBox({
  screen,
  name: "Your letter",
  hint: "Write to the lighthouse",
  letters: 240,
  pictures: { most: 3, mostBytes: 300_000, longestSide: 1280 },
  draft: {
    read: () => drafts.draftOf(draftName),
    keep: (words) => drafts.putDraft(draftName, words),
  },
  keys: [{ deliver }],
});
const broken = button(
  { words: "Break the line" },
  () => {
    line.isBroken = !line.isBroken;
    setLatched(broken, line.isBroken);
  },
  "latch",
);
setLatched(broken, line.isBroken);
screen.add(
  make(
    "section",
    { class: "letters panel", "aria-label": "Letters" },
    make("h2", { class: "title" }, "The lighthouse"),
    arrived,
    box.node,
    make("div", {}, broken),
  ),
);
