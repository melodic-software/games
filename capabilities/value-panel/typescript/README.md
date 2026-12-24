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
- **`store` keeps sets under a name.** `savedSets` does it through the server of the page, with GET and POST at `/sets/` and the subject. Without a store, nothing can be saved. An older set may not fit the list any more: a number then stops at the end of its range, and what means nothing is left out.
- **`first`** is something of the game that stands above all values. `arranged` is called when the panel has opened, closed or moved.
- **One value alone** needs no panel: `valueRow(screen, { book, spot })` is a row for a page of your own, on a `ValueBook`. It does not follow the book by itself: call `book.onChange(() => row.show())`, and `row.show()` once at the start. Make it before you wait for `screen.ready`, or it stands there without its styles for a moment. With `hasEnds`, the words for less and more stand under it.
- **A `ValueBook`** also knows what was `changed`, from what, when and `by` whom. `resetMany` takes several changes back in one step, and `startHere` makes the values as they are now the new start.

It is served like [screen-parts](../../screen-parts/typescript/README.md#serving-it). A server without a build step also has to name `culori/fn`, which mixes the colors.
