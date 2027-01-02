import { icon, make } from "@melodic-software/design-system";
import { smallFile } from "@melodic-software/message-composer";

import { previewOf } from "../../core/preview-of-file.ts";
import { word } from "../strings.ts";

const sheet = { name: "file", lines: "M4 2h5l3 3v9H4zM9 2v3h3" };

export function keyToFile(file: File, open: () => void): HTMLElement {
  const name = word("file.open", { name: file.name });
  return make(
    "button",
    { type: "button", class: "opens-file", title: name, "aria-label": name, onclick: open },
    previewOf(file) === "picture" ? undefined : icon(sheet),
    ...smallFile(file),
  );
}
