import { openScreen } from "@melodic-software/design-system";
import { openWritingBox } from "@melodic-software/message-composer";

const screen = openScreen({ name: "broken-line" });
const sent: string[] = [];
const ids: string[] = [];
const holding = { until: Promise.resolve() };
const answers = ["The line is broken.", undefined];
let kept = "Half a";
const box = openWritingBox({
  screen,
  name: "Your idea",
  letters: 40,
  pictures: { most: 2, mostBytes: 300_000, longestSide: 100 },
  draft: {
    read: () => kept,
    keep(words) {
      kept = words;
    },
  },
  keys: [
    {
      async deliver({ id, words, pictures }) {
        ids.push(id);
        sent.push(`${words} + ${pictures.map(({ type }) => type).join()}`);
        await holding.until;
        return answers.shift();
      },
    },
  ],
});
screen.add(box.node);
await screen.ready;
Object.assign(globalThis, { box, sent, ids, holding, kept: () => kept });
