import { make } from "@melodic-software/design-system";
import { smallFile } from "@melodic-software/message-composer";

import { word } from "../strings.ts";

export function keyToFile(file: File, open: () => void): HTMLElement {
  const name = word("file.open", { name: file.name });
  return make(
    "button",
    { type: "button", class: "opens-file", title: name, "aria-label": name, onclick: open },
    ...smallFile(file),
  );
}
