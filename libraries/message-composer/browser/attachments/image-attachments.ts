import { icon, make } from "@melodic-software/design-system";

import { word } from "../strings.ts";
import { hearFiles, type PasteTarget } from "./arriving-files.ts";
import type { FileLimits, PictureLimits, PictureSigns } from "./limits.ts";
import { isMoving, isPicture, pickedPictures } from "./picture-types.ts";
import { decodePicture, redrawPicture } from "./resize-image.ts";
import { writtenSize } from "./written-size.ts";

interface Given {
  readonly box: HTMLElement;
  readonly field: HTMLElement;
  readonly limits: PictureLimits | FileLimits;
  readonly signs: PictureSigns;
  readonly pasteOn: PasteTarget | undefined;
  readonly open: OpenPicture | undefined;
  readonly tell: (words: string) => void;
  readonly changed: () => void;
}
export type OpenPicture = (pictures: readonly Blob[], at: number) => void;
export interface ChosenPictures {
  readonly shown: HTMLElement;
  readonly add: readonly HTMLElement[];
  /** False also while a picture is still being read. */
  readonly isEmpty: boolean;
  now(): readonly Blob[];
  /** Waits for those that are still being read. */
  all(): Promise<readonly Blob[]>;
  put(pictures: readonly Blob[]): void;
  take(files: readonly File[]): void;
  drop(pictures: readonly Blob[]): void;
  dispose(): void;
}
interface Shown {
  readonly picture: Blob;
  readonly key: HTMLElement;
}

const longestSmallSide = 240;

let drawingSmall: Promise<void> = Promise.resolve();

function smallPicture(picture: Blob): HTMLElement {
  const canvas = make("canvas");
  drawingSmall = drawingSmall.then(async () => {
    try {
      const drawn = await decodePicture(picture);
      const share = Math.min(1, longestSmallSide / Math.max(drawn.width, drawn.height));
      canvas.width = Math.max(1, Math.round(drawn.width * share));
      canvas.height = Math.max(1, Math.round(drawn.height * share));
      canvas.getContext("2d")?.drawImage(drawn, 0, 0, canvas.width, canvas.height);
      drawn.close();
    } catch {
      canvas.remove();
    }
  });
  return canvas;
}
const namesOfDrawn = new WeakMap<Blob, string>();
const nameOf = (file: Blob): string =>
  file instanceof File ? file.name : (namesOfDrawn.get(file) ?? file.type);

export function smallFile(file: Blob): readonly HTMLElement[] {
  const name = make("span", { class: "writing-name" }, nameOf(file));
  if (!file.type.startsWith("image/") || file.size === 0) {
    return [name];
  }
  return [smallPicture(file), name];
}
const isStillEmptyPicture = ({ type, size }: Blob): boolean =>
  type.startsWith("image/") && size === 0;

export function choosePictures(given: Given): ChosenPictures {
  const { box, field, limits, signs, pasteOn, open, tell, changed } = given;
  const areFiles = !("longestSide" in limits);
  const noun = areFiles ? "files" : "pictures";
  const shown = make("div", { class: "writing-pictures" });
  let chosen: readonly Shown[] = [];
  let reading: Promise<void> = Promise.resolve();
  let coming = 0;

  const pictures = (): readonly Blob[] => chosen.map(({ picture }) => picture);
  function keyOf(picture: Blob): HTMLElement {
    const name = nameOf(picture);
    const isComing = isStillEmptyPicture(picture);
    const small = [
      ...(isComing ? [make("canvas")] : []),
      ...(areFiles ? smallFile(picture) : []),
      ...(areFiles || isComing ? [] : [smallPicture(picture)]),
    ];
    const drop = make(
      "button",
      {
        type: "button",
        class: "writing-drop",
        title: open && word(`${noun}.leaveOut`, { name }),
        "aria-label": word(`${noun}.leaveOut`, { name }),
        onclick: () => leaveOut(picture),
      },
      ...(open ? [] : small),
      signs.leaveOut === undefined
        ? icon("close")
        : make("span", { class: "writing-sign", "aria-hidden": "true" }, signs.leaveOut),
    );
    if (!open) {
      return drop;
    }
    const title = word(`${noun}.open`, { name });
    const opens = make(
      "button",
      {
        type: "button",
        class: "writing-open",
        title,
        "aria-label": title,
        onclick: () => open(pictures(), pictures().indexOf(picture)),
      },
      ...small,
    );
    return make("span", { class: "writing-file" }, opens, drop);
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
    const hadFocus = shown.matches(":focus-within");
    const isByKey = shown.querySelector(":focus-visible") !== null;
    tell("");
    put(pictures().filter((one) => one !== picture));
    if (hadFocus) {
      (isByKey ? add : field).focus();
    }
  }
  const tooLarge = ({ name }: File, most: number): string =>
    word("files.tooLarge", { name, most: writtenSize(most) });
  async function drawAnew(file: File, within: PictureLimits): Promise<Blob | string> {
    if (!isPicture(file)) {
      return word("pictures.kinds");
    }
    try {
      return (await redrawPicture(file, within)) ?? tooLarge(file, within.mostBytes);
    } catch {
      return word("pictures.unreadable", { name: file.name });
    }
  }
  async function takeOne(file: File): Promise<string | undefined> {
    const { most = Number.POSITIVE_INFINITY, mostBytes = Number.POSITIVE_INFINITY } = limits;
    const taken = "longestSide" in limits ? await drawAnew(file, limits) : file;
    if (typeof taken === "string") {
      return taken;
    }
    if (taken.size > mostBytes) {
      return tooLarge(file, mostBytes);
    }
    if (chosen.length >= most) {
      return word(`${noun}.most`, { most });
    }
    namesOfDrawn.set(taken, file.name);
    put([...pictures(), taken]);
    return !areFiles && (await isMoving(file).catch(() => false))
      ? word("pictures.still", { name: file.name })
      : undefined;
  }
  function take(files: readonly File[]): void {
    tell("");
    const told = new Set<string>();
    for (const file of files) {
      coming += 1;
      reading = reading
        .then(async () => {
          const said = await takeOne(file);
          if (said) {
            tell([...told.add(said)].join(" "));
          }
        })
        .catch(reportError)
        .finally(() => {
          coming -= 1;
        });
    }
  }

  const files = make("input", {
    type: "file",
    multiple: true,
    hidden: true,
    accept: areFiles ? "" : pickedPictures,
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
    take,
    drop: (gone) => put(pictures().filter((one) => !gone.includes(one))),
    dispose: hearFiles({ box, field, pasteOn, take }),
  };
}
