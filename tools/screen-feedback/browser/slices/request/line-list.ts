import { make } from "@melodic-software/design-system";

import { quietButton } from "../../keys.ts";
import { word } from "../../strings.ts";
import type { Line } from "./in-words.ts";

function keyToEdit({ step, name }: Line, change: (step: number) => void): HTMLElement {
  const face = { words: word("request.change"), help: word("request.changeHelp") };
  const key = quietButton(face, () => change(step));
  key.ariaLabel = word("request.changeName", { name });
  return key;
}
export const lineList = (lines: readonly Line[], change?: (step: number) => void): HTMLElement =>
  make(
    "dl",
    { class: "request-lines" },
    ...lines.flatMap((line) => [
      make("dt", {}, line.name),
      make("dd", {}, make("span", {}, line.words), change && keyToEdit(line, change)),
    ]),
  );
