import { button, icon, openMenu, radioGroup, setWords } from "@melodic-software/design-system";
import { readSetting, type Setting } from "@melodic-software/tuning-values/value.ts";
import type { Spot, ValueBook } from "@melodic-software/tuning-values/value-store.ts";

import type { Control } from "./control.ts";

const titled = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
const lettersInOneRadioGroup = 25;

/** A radio group for a switch or a few short words, and a list for more. */
export function choiceControl(book: ValueBook, spot: Spot): Control {
  const value = book.valueOf(spot);
  const isSwitch = value.kind === "switch";
  const settings: readonly Setting[] = isSwitch ? [false, true] : (value.options ?? []);
  const options = settings.map((setting) => {
    const words = readSetting(value, setting);
    return { value: String(setting), words: value.optionWords ? words : titled(words) };
  });
  const wordsFor = (setting: Setting): string =>
    options.find((option) => option.value === String(setting))?.words ?? "";
  const choose = (option: string): void => {
    book.set(spot, isSwitch ? option === "true" : option);
    book.settle();
  };

  if (options.map(({ words }) => words).join("").length <= lettersInOneRadioGroup) {
    const { node, show, mark } = radioGroup({
      name: value.label,
      options,
      now: String(book.now(spot)),
      choose,
      look: "small",
    });
    node.classList.add(isSwitch ? "row-side" : "row-run");
    return {
      nodes: [node],
      show(now, other) {
        show(String(now));
        mark(other?.letter ?? "", other && String(other.setting));
      },
    };
  }

  let compared: Parameters<Control["show"]>[1];
  const openList = (): unknown =>
    openMenu(
      key,
      value.label,
      options.map((option) => ({
        words: option.words,
        note: compared && option.value === String(compared.setting) ? compared.letter : "",
        choose: () => choose(option.value),
      })),
    );
  const key = button({ words: "" }, openList, "small");
  key.classList.add("row-run", "row-list");
  key.setAttribute("aria-haspopup", "menu");
  key.append(icon("down"));
  return {
    nodes: [key],
    show(now, other) {
      setWords(key, wordsFor(now));
      key.setAttribute("aria-label", `${value.label}: ${readSetting(value, now)}`);
      compared = other;
      if (other) {
        key.dataset["other"] = other.letter;
      } else {
        delete key.dataset["other"];
      }
    },
  };
}
