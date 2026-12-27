# picture-copies

Makes smaller copies of pictures when they are asked for. A browser that shrinks a large picture far, or only a piece of it, skips dots, and every edge is jagged.

```ts
import { join } from "node:path";
import { fileAt, serveLocally } from "@melodic-software/local-web-server";
import { openPictureCopies } from "@melodic-software/image-resizing";

const copies = openPictureCopies(join(folder, "copies"));
const size = await copies.sizeOf(picture);
await using server = await serveLocally({
  port: 4440,
  answers: {
    "GET /picture": async ({ query }) => {
      const width = Number(query.get("width"));
      const copy = size && (await copies.copyOf({ file: picture, size }, width));
      return fileAt(copy ?? picture);
    },
  },
});
```

- **`copyOf` gives the copy that is at least as wide** as was asked for, out of a few widths, so that a page asks for each only once. `copies.widthsUpTo(own)` names these widths, for a `srcset`. Width 0 asks for the largest one. Nothing is ever enlarged.
- **Your own widths and quality:** `openPictureCopies(folder, { widths: [480, 960], quality: 88 })`.
- **A piece** is given in shares of the picture: `{ left: 0.5, top: 0, width: 0.5, height: 1 }` is its right half.
- **A picture that was changed** gets new copies.
- **It needs [ImageMagick](https://imagemagick.org).** Without it, `canMake` says no, and `sizeOf` and `copyOf` give nothing. Show the picture itself then.
- **The folder is yours.** Delete it when nobody asks any more, after `done()`.
