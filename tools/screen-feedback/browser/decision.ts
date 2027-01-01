import { make } from "@melodic-software/design-system";

interface Given {
  readonly id: string;
  readonly more?: HTMLElement;
  readonly keys: readonly HTMLButtonElement[];
}

export function decision({ id, more, keys }: Given) {
  const about = make("p", { class: "told", id });
  const failed = make("p", { class: "told", role: "status" });
  const node = make(
    "div",
    { class: "sure", role: "group", tabindex: -1, "aria-labelledby": id, hidden: true },
    about,
    more,
    failed,
    make("div", { class: "send" }, ...keys),
  );
  return { node, about, failed };
}
