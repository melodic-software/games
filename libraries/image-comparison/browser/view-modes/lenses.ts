import { make } from "@melodic-software/design-system";

import { word } from "../strings.ts";
import type { Framed, Layer, Lens } from "./lens.ts";
import { silhouetteOf } from "./silhouette.ts";

export const placeFramed = (node: HTMLElement, { left, top, wide, high }: Framed): void => {
  Object.assign(node.style, {
    width: `${wide}px`,
    height: `${high}px`,
    transform: `translate(${Math.round(left)}px, ${Math.round(top)}px)`,
  });
};

async function silhouetteLayer(image: HTMLImageElement): Promise<Layer> {
  await image.decode();
  const node = silhouetteOf(image);
  return { node, draw: (framed) => placeFramed(node, framed) };
}

function tiles(image: HTMLImageElement): Layer {
  const node = make("div", { class: "pane-tiles" });
  node.style.backgroundImage = `url("${image.src}")`;
  return {
    node,
    draw({ left, top, wide, high }) {
      node.style.backgroundSize = `${wide / 2}px ${high / 2}px`;
      node.style.backgroundPosition = `${left}px ${top}px`;
    },
  };
}

export const plainLens: Lens = {
  id: "picture",
  words: word("lens.picture"),
  help: word("lens.picture.help"),
};
export const squintLens: Lens = {
  id: "squint",
  words: word("lens.squint"),
  help: word("lens.squint.help"),
};
export const silhouetteLens: Lens = {
  id: "silhouette",
  words: word("lens.silhouette"),
  help: word("lens.silhouette.help"),
  layer: silhouetteLayer,
};
export const repeatLens: Lens = {
  id: "repeat",
  words: word("lens.repeat"),
  help: word("lens.repeat.help"),
  layer: tiles,
};
