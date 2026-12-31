import { make, quietKey, setLatched } from "@melodic-software/design-system";

import { Refused } from "../core/refused.ts";
import type { Desk, Draft, PictureKind } from "./slice.ts";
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

export function pictureKeys(
  { addPicture, pictureGaps }: Pick<Desk, "addPicture" | "pictureGaps">,
  { began, failed }: { readonly began: () => void; readonly failed: (why: string) => void },
) {
  let withMarks = true;
  let hadDraft = false;
  const openKey = quietKey({ words: "", icon: camera, name: word("picture.add") }, () =>
    setOpen(ways.hidden === true),
  );
  const marks = quietKey({ words: word("picture.withMarks") }, () => {
    withMarks = !withMarks;
    setLatched(marks, withMarks);
  });
  const wayTo = (kind: PictureKind): HTMLButtonElement =>
    quietKey({ words: word(`picture.${kind}`) }, () => {
      setOpen(false);
      began();
      addPicture(kind, withMarks).catch((error: unknown) => failed(whyNot(error)));
    });
  const ofMark = wayTo("mark");
  const ways = make(
    "div",
    { class: "picture-ways", role: "group", "aria-label": word("picture.add"), hidden: true },
    ofMark,
    wayTo("area"),
    wayTo("page"),
    marks,
    ...(pictureGaps === undefined ? [] : [make("p", { class: "picture-gaps" }, pictureGaps)]),
  );
  function setOpen(isOpen: boolean): void {
    ways.hidden = !isOpen;
    openKey.ariaExpanded = String(isOpen);
  }
  setOpen(false);
  setLatched(marks, withMarks);
  return {
    openKey,
    ways,
    show(draft: Draft | undefined): void {
      ofMark.hidden = !draft?.where;
      if (hadDraft && !draft) {
        setOpen(false);
      }
      hadDraft = draft !== undefined;
    },
  };
}
