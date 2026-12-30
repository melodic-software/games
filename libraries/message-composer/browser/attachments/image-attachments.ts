import { icon, make } from "@melodic-software/design-system";

import { word } from "../strings.ts";
import { hearFiles, type PasteTarget } from "./arriving-files.ts";
import type { PictureLimits, PictureSigns } from "./limits.ts";
import { chosenKinds, pictureFrom } from "./resize-image.ts";

interface Given {
  readonly box: HTMLElement;
  readonly field: HTMLElement;
  readonly limits: PictureLimits;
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
interface Shown {
  readonly picture: Blob;
  readonly key: HTMLElement;
}

function smallOf(picture: Blob): HTMLElement {
  const canvas = make("canvas");
  createImageBitmap(picture).then((drawn) => {
    canvas.width = drawn.width;
    canvas.height = drawn.height;
    canvas.getContext("2d")?.drawImage(drawn, 0, 0);
    drawn.close();
  }, reportError);
  return canvas;
}

export function choosePictures(given: Given): ChosenPictures {
  const { box, field, limits, signs, pasteOn, tell, changed } = given;
  const { otherFiles } = limits;
  const noun = otherFiles ? "files" : "pictures";
  const shown = make("div", { class: "writing-pictures" });
  let chosen: readonly Shown[] = [];
  let reading: Promise<void> = Promise.resolve();
  let coming = 0;

  const pictures = (): readonly Blob[] => chosen.map(({ picture }) => picture);
  const isOther = ({ type }: Blob): boolean => otherFiles?.kinds.includes(type) ?? false;
  function keyOf(picture: Blob): HTMLElement {
    const shownName = picture instanceof File ? picture.name : picture.type;
    const name = isOther(picture) ? shownName : undefined;
    return make(
      "button",
      {
        type: "button",
        class: "writing-drop",
        "aria-label":
          name === undefined ? word("pictures.leaveOut") : word("files.leaveOut", { name }),
        onclick: () => leaveOut(picture),
      },
      name === undefined ? smallOf(picture) : make("span", { class: "writing-name" }, name),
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
    const taken = isOther(file) ? file : await pictureFrom(file, limits);
    if (!taken) {
      tell(word(`${noun}.kinds`, { name }));
    } else if (otherFiles && taken === file && size > otherFiles.mostBytes) {
      tell(word("files.tooLarge", { name }));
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
    accept: [...chosenKinds, ...(otherFiles?.kinds ?? [])].join(","),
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
