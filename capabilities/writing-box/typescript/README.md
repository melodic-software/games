# writing-box

A field where people write to somebody. It grows with its words, takes pictures that are chosen, pasted or dropped, and keeps everything until it has arrived:

```ts
import { openScreen } from "@melodic-software/screen-parts";
import { openWritingBox } from "@melodic-software/writing-box";

const screen = openScreen({ name: "letters" });
const box = openWritingBox({
  screen,
  name: "Your letter",
  letters: 500,
  pictures: { most: 3, mostBytes: 300_000, longestSide: 1280 },
  keys: [{ deliver: async (letter) => ((await post(letter)) ? undefined : "The line is broken.") }],
});
screen.add(box.node);
```

`npm run example --workspace capabilities/writing-box/typescript` opens a page to try it on.

- **`deliver` answers with nothing** once the letter has arrived, and otherwise with the sentence that says why not. Then everything stays in the box. The same letter sent again has the same `id`, so whoever takes it can leave out what it has already.
- **What is written meanwhile stays,** when a letter is still on its way.
- **Pictures are drawn anew** before they are sent: within `longestSide` and `mostBytes`, and without the place and time that a phone writes into them. Without `pictures` the box takes none. `drawSmall` does the same for a drawing of your own.
- **`draft`** says where words are kept that were begun, such as `keepDrafts` of [screen-parts](../../screen-parts/typescript/README.md).
- **Enter sends,** and Shift with Enter begins a new line. On a phone Enter begins a new line, and only the key sends. `staysAfterSending` leaves the keyboard in the field for whoever goes on writing.
- **A box before its screen?** Leave `screen` out, and let the screen `wear(writingLook)` once it is there.
- **`pictureSigns`** gives the keys for pictures words and a mark of your own, such as the keys that paste on the computers of your people.
- **Several keys** may send to different places. `send` does it from a key of your own, and `beside` puts your own things into the row.
- **`--writing-key` and `--writing-apart`** say how high the keys are, and how far apart things lie.

It is served like [screen-parts](../../screen-parts/typescript/README.md#serving-it).
