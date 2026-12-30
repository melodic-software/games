import { icon, make } from "@melodic-software/design-system";

import { word } from "../strings.ts";
import { hearFiles, type PasteTarget } from "./arriving-files.ts";
import type { FileLimits, PictureLimits, PictureSigns } from "./limits.ts";
import { chosenKinds, pictureFrom } from "./resize-image.ts";

interface Given {
  readonly box: HTMLElement;
  readonly field: HTMLElement;
  readonly limits: PictureLimits | FileLimits;
  readonly signs: PictureSigns;
  readonly pasteOn: PasteTarget | undefined;
  readonly tell: (words: string) => void;
  readonly changed: () => void;
}
export interface ChosenPictures {
  readonly shown: HTMLElement;
  readonly add: readonly HTMLElement[];
  /** False also while a picture is still being read. */
  readonly isEmpty: boolean;
  now(): readonly Blob[];
  /** Waits for those that are still being read. */
  all(): Promise<readonly Blob[]>;
  put(pictures: readonly Blob[]): void;
  drop(pictures: readonly Blob[]): void;
  dispose(): void;
}
const bytesOfMegabyte = 1024 * 1024;
interface Shown {
  readonly picture: Blob;
  readonly key: HTMLElement;
}

const longestSmallSide = 240;

function smallPicture(picture: Blob, isBroken: () => void = () => undefined): HTMLElement {
  const canvas = make("canvas");
  createImageBitmap(picture).then((drawn) => {
    const share = Math.min(1, longestSmallSide / Math.max(drawn.width, drawn.height));
    canvas.width = Math.max(1, Math.round(drawn.width * share));
    canvas.height = Math.max(1, Math.round(drawn.height * share));
    canvas.getContext("2d")?.drawImage(drawn, 0, 0, canvas.width, canvas.height);
    drawn.close();
  }, isBroken);
  return canvas;
}
/** Files keep their names, and one that can be drawn shows itself as well. */
export function smallFile(file: Blob): readonly HTMLElement[] {
  const name = make(
    "span",
    { class: "writing-name" },
    file instanceof File ? file.name : file.type,
  );
  if (!file.type.startsWith("image/") || file.size === 0) {
    return [name];
  }
  const small = smallPicture(file, () => small.remove());
  return [small, name];
}

export function choosePictures(given: Given): ChosenPictures {
  const { box, field, limits, signs, pasteOn, tell, changed } = given;
  const areFiles = !("longestSide" in limits);
  const noun = areFiles ? "files" : "pictures";
  const shown = make("div", { class: "writing-pictures" });
  let chosen: readonly Shown[] = [];
  let reading: Promise<void> = Promise.resolve();
  let coming = 0;

  const pictures = (): readonly Blob[] => chosen.map(({ picture }) => picture);
  function keyOf(picture: Blob): HTMLElement {
    const name = picture instanceof File ? picture.name : picture.type;
    return make(
      "button",
      {
        type: "button",
        class: "writing-drop",
        "aria-label": word(`${noun}.leaveOut`, { name }),
        onclick: () => leaveOut(picture),
      },
      ...(areFiles ? smallFile(picture) : [smallPicture(picture)]),
      signs.leaveOut === undefined
        ? icon("close")
        : make("span", { class: "writing-sign", "aria-hidden": "true" }, signs.leaveOut),
    );
  }
  function put(next: readonly Blob[]): void {
    chosen = next.map(
      (picture) =>
        chosen.find((one) => one.picture === picture) ?? { picture, key: keyOf(picture) },
    );
    shown.replaceChildren(...chosen.map(({ key }) => key));
    changed();
  }
  function leaveOut(picture: Blob): void {
    const hadKeyboard = shown.matches(":focus-within");
    tell("");
    put(pictures().filter((one) => one !== picture));
    if (hadKeyboard) {
      add.focus();
    }
  }
  async function takeOne(file: File): Promise<void> {
    const { name, size } = file;
    const taken = "longestSide" in limits ? await pictureFrom(file, limits) : file;
    if (!taken) {
      tell(word("pictures.kinds"));
    } else if (areFiles && size > limits.mostBytes) {
      tell(word("files.tooLarge", { name, most: Math.floor(limits.mostBytes / bytesOfMegabyte) }));
    } else if (chosen.length >= limits.most) {
      tell(word(`${noun}.most`, { most: limits.most }));
    } else {
      put([...pictures(), taken]);
    }
  }
  function take(files: readonly File[]): void {
    tell("");
    for (const file of files) {
      coming += 1;
      reading = reading
        .then(() => takeOne(file))
        .finally(() => {
          coming -= 1;
        });
    }
  }

  const files = make("input", {
    type: "file",
    multiple: true,
    hidden: true,
    accept: areFiles ? "" : chosenKinds.join(","),
    onchange() {
      const picked = [...(files.files ?? [])];
      files.value = "";
      take(picked);
    },
  });
  const add = make(
    "button",
    {
      type: "button",
      class: "writing-add",
      title: signs.addHow ?? word(`${noun}.addHow`),
      "aria-label": word(`${noun}.add`),
      onclick: () => files.click(),
    },
    icon("clip"),
  );
  return {
    shown,
    add: [files, add],
    get isEmpty() {
      return chosen.length === 0 && coming === 0;
    },
    now: pictures,
    async all() {
      await reading;
      return pictures();
    },
    put,
    drop: (gone) => put(pictures().filter((one) => !gone.includes(one))),
    dispose: hearFiles({ box, field, pasteOn, take }),
  };
}
