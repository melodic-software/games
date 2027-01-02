import { make } from "@melodic-software/design-system";

import schema from "#schemas/feedback-theme.schema.json" with { type: "json" };

import { button } from "../../keys.ts";
import { word } from "../../strings.ts";

export function nameField() {
  let use = (_name: string): void => undefined;
  let cameFrom: HTMLElement | undefined;
  const field = make("input", {
    class: "theme-name-field",
    maxlength: schema.$defs.name.maxLength,
    required: true,
    "aria-label": word("themes.name"),
    title: word("themes.name"),
  });
  const save = button(
    { words: word("themes.save"), help: word("themes.saveHelp") },
    () => undefined,
    "small",
    "go",
  );
  save.type = "submit";
  const node = make("form", { class: "theme-naming", hidden: true }, field, save);
  function close(): void {
    node.hidden = true;
    cameFrom?.focus();
  }
  node.addEventListener("submit", (event) => {
    event.preventDefault();
    use(field.value.trim());
  });
  node.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && event.target === field) {
      event.preventDefault();
      node.requestSubmit(save);
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  return {
    node,
    close,
    ask(name: string, from: HTMLElement, then: (name: string) => void): void {
      use = then;
      cameFrom = from;
      field.value = name;
      node.hidden = false;
      field.select();
      field.focus();
    },
  };
}
