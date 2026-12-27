# value-panel

Gives any list in the [values format](../../values/contract/values.schema.json) a panel of controls, over whatever runs:

```ts
import { openScreen } from "@melodic-software/screen-parts";
import { openValuePanel } from "@melodic-software/value-panel";

const screen = openScreen({ name: "kites" });
const panel = openValuePanel(screen, { lists: [kites], changed: (values) => fly(values) });
screen.listen(panel.keys);
```

`npm run example --workspace capabilities/value-panel/typescript` opens a page to try it on.

- **`changed` gets the whole list again,** with the settings in use now. The list that was given stays as it was.
- **`showPart`** shows only the values that shape one thing, on a card beside it. `room` says where a card may stand when bars take some of the window.
- **Two sets, A and B,** can be compared. `showBoth` is for a scene that can show them side by side.
- **`store` keeps sets under a name.** `savedSets` does it through the server of the page, with GET and POST at `/sets/` and the subject. `keepSets(folder)` from `@melodic-software/value-panel/keep-sets.ts` gives the answers to that, for [local-server](../../local-server/typescript/README.md): one file for each set. Without a store, nothing can be saved. An older set may not fit the list any more: a number then stops at the end of its range, and what means nothing is left out.
- **`first`** is something of the game that stands above all values. `arranged` is called when the panel has opened, closed or moved.
- **One value alone** needs no panel: `valueRow(screen, { book, spot })` is a row for a page of your own, on a `ValueBook`. It does not follow the book by itself: call `book.onChange(() => row.show())`, and `row.show()` once at the start. Make it before you wait for `screen.ready`, or it stands there without its styles for a moment. With `hasEnds`, the words for less and more stand under it.
- **A `ValueBook`** also knows what was `changed`, from what, when and `by` whom. `resetMany` takes several changes back in one step, and `startHere` makes the values as they are now the new start.
- **`changeList`** is a list of what was changed, by whom and when, that takes back one change or all. `cameWith` are the settings that somebody else had chosen before, and one key goes back to them. `showMe` adds a key to each line, and `warn` puts sentences under the list. `book.remember` brings back who changed what, when a page opens again.
- **`changesOf(book, { subject, why })`** writes that list down in the [changes format](../../values/contract/changes.schema.json), to keep it or to send it to somebody.

It is served like [screen-parts](../../screen-parts/typescript/README.md#serving-it). A server without a build step also has to name `culori/fn`, which mixes the colors.

## What a value did

`@melodic-software/value-panel/effect.ts` compares two runs of the same seconds, one with the old settings and one with the new. It knows no page and no game: a `Reading` says where a thing is in a moment, where it heads, and which number is of interest.

- **`compare`** says where the two part, how far apart they get before that, and what happened in only one of them.
- **`beginnings` and `showsMore`** look through a recording for the seconds that show the most.
- **`bondOf`** says whether two changes lean on each other, such as one that stops the other.
