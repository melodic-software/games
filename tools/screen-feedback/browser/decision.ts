import { make } from "@melodic-software/design-system";

interface Given {
  readonly id: string;
  readonly name?: string;
  readonly more?: HTMLElement;
  readonly keys: readonly HTMLButtonElement[];
}

export function decision({ id, name, more, keys }: Given) {
  const about = make("p", { class: "told", id });
  const named = name ? { "aria-label": name, "aria-describedby": id } : { "aria-labelledby": id };
  const failed = make("p", { class: "told", role: "status" });
  const node = make(
    "div",
    { class: "sure", role: "group", tabindex: -1, ...named, hidden: true },
    about,
    more,
    failed,
    make("div", { class: "send" }, ...keys),
  );
  return { node, about, failed };
}
