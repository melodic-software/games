import { openMenu } from "@melodic-software/design-system";

import { Refused } from "../core/refused.ts";
import { asControl } from "./controls.ts";
import { quietButton } from "./keys.ts";
import type { Desk, PictureKind } from "./slice.ts";
import { word } from "./strings.ts";

const camera = {
  name: "camera",
  lines: "M2.2 5h2.6L6 3.2h4L11.2 5h2.6v7.6H2.2zM8 6.4a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4",
};

function whyNot(error: unknown): string {
  const about = error instanceof Refused ? error.about : "";
  if (about.startsWith("late")) {
    return word("picture.none.late");
  }
  switch (about) {
    case "private":
      return word("picture.none.private");
    case "outside":
      return word("picture.outside");
    default:
      return word("picture.failed");
  }
}

export function pictureKey(
  {
    addPicture,
    drafts,
    pictureGaps,
    takesPictures,
    toolsToMarkWith,
  }: Pick<Desk, "addPicture" | "drafts" | "pictureGaps" | "takesPictures" | "toolsToMarkWith">,
  failed: (why: string) => void,
) {
  let withMarks = true;
  let closeMenu = (): void => undefined;
  let about: string | undefined;
  const wayTo = (kind: PictureKind) => ({
    words: word(`picture.${kind}`),
    help: word(`picture.${kind}Help`),
    choose(): void {
      key.blur();
      addPicture(kind, withMarks).catch((error: unknown) => failed(whyNot(error)));
    },
  });
  const face = { words: "", icon: camera, name: word("picture.add"), class: "writing-add" };
  const press = (): void => {
    const rows = [
      ...(drafts.now()?.where ? [wayTo("mark")] : []),
      ...(toolsToMarkWith().length === 0 ? [] : [wayTo("area")]),
      wayTo("page"),
      {
        words: word("picture.withMarks"),
        help: word("picture.withMarksHelp"),
        isOn: withMarks,
        choose(): void {
          withMarks = !withMarks;
        },
      },
    ];
    closeMenu = openMenu(key, word("picture.add"), rows, pictureGaps);
  };
  const key = asControl("screenshot", quietButton(face, press));
  return {
    key,
    show(): void {
      key.hidden = !takesPictures();
      const { item, target } = drafts.now() ?? {};
      const now = JSON.stringify([item?.id, item?.target.length, target]);
      if (now !== about) {
        about = now;
        closeMenu();
      }
    },
  };
}
