# picture-table

Lays pictures side by side, as large as the window allows. Whoever comes closer to one comes closer to all, at the same spot:

```ts
import { Looking, PictureTable } from "@melodic-software/picture-table";
import { openScreen } from "@melodic-software/screen-parts";

const screen = openScreen({ name: "storks" });
const table = new PictureTable({ looking: new Looking(screen), choose, matched });
screen.add(table.node);
table.hang("storks", pictures);
table.show({ names: ["A", "B"], chosen: "B", marks: new Map() });
```

`npm run example --workspace capabilities/picture-table/typescript` opens a page to try it on.

- **A lens** shows something else in the place of every picture: `table.wear(outlineLens)`. A `Lens` of your own draws a layer over the picture. The outline takes for backdrop what an edge can reach. A figure may be cut off by the lower edge, so there only what looks like the backdrop counts.
- **`hang` keeps what was loaded** under the name of a set. Hang the set again with other pictures, and only the new ones are loaded.
- **Tables that share one `Looking`** are looked at in the same place at once.
- **`startMatching`** asks for the same thing in every picture, such as an eye, and then lays all of them on it. `matched` is called after every one. Without a mouse, `aimBy` moves a ring over the picture that is asked for, and `takeAim` takes the spot under it.
- **A picture from another site** is shown in any case. A lens that reads its dots, such as the outline, needs that site to [allow it](https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image) with `Access-Control-Allow-Origin`. Where it does not, the picture itself stays, and says that the lens cannot be shown.
- **`copies`** of a picture are smaller or larger files of the same thing. The browser takes the one that fits, and a larger one once somebody has come closer.
- **To put something on a picture,** such as a pin, ask `placeOf` where a spot of it is in the window. `choose` says which spot was clicked. `isBare` leaves the names away.
- **To put something under the pictures,** ask `heightIn` how much of a room they take. Once `isNear`, they take all of it.

It is served like [screen-parts](../../screen-parts/typescript/README.md#serving-it).
