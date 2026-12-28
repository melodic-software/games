import { icon, make } from "@melodic-software/design-system";

import { word } from "../strings.ts";
import { hearFiles } from "./arriving-files.ts";
import type { PictureLimits, PictureSigns } from "./limits.ts";
import { chosenKinds, pictureFrom } from "./resize-image.ts";

interface Given {
  readonly box: HTMLElement;
  readonly field: HTMLElement;
  readonly limits: PictureLimits;
  readonly signs: PictureSigns;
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
  readonly address: string;
}

export function choosePictures(given: Given): ChosenPictures {
  const { box, field, limits, signs, tell, changed } = given;
  const shown = make("div", { class: "writing-pictures" });
  let chosen: readonly Shown[] = [];
  let reading: Promise<void> = Promise.resolve();
  let coming = 0;

  const pictures = (): readonly Blob[] => chosen.map(({ picture }) => picture);
  const keyOf = ({ picture, address }: Shown): HTMLElement =>
    make(
      "button",
      {
        type: "button",
        class: "writing-drop",
        "aria-label": word("pictures.leaveOut"),
        onclick: () => leaveOut(picture),
      },
      make("img", { src: address, alt: "" }),
      signs.leaveOut === undefined
        ? icon("close")
        : make("span", { class: "writing-sign", "aria-hidden": "true" }, signs.leaveOut),
    );
  function put(next: readonly Blob[]): void {
    for (const { picture, address } of chosen) {
      if (!next.includes(picture)) {
        URL.revokeObjectURL(address);
      }
    }
    chosen = next.map(
      (picture) =>
        chosen.find((one) => one.picture === picture) ?? {
          picture,
          address: URL.createObjectURL(picture),
        },
    );
    shown.replaceChildren(...chosen.map(keyOf));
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
    const picture = await pictureFrom(file, limits);
    if (!picture) {
      tell(word("pictures.kinds"));
    } else if (chosen.length >= limits.most) {
      tell(word("pictures.most", { most: limits.most }));
    } else {
      put([...pictures(), picture]);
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
    accept: chosenKinds.join(","),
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
      title: signs.addHow ?? word("pictures.addHow"),
      "aria-label": word("pictures.add"),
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
    dispose: hearFiles({ box, field, take }),
  };
}
