import {
  cap,
  countBadge,
  lever,
  make,
  openScreen,
  quietKey,
  setLatched,
  slider,
  usualKey,
  wheel,
} from "@melodic-software/design-system";

const nothing = (): void => undefined;

function pressed(key: HTMLButtonElement): HTMLButtonElement {
  setLatched(key, true);
  return key;
}
function off(key: HTMLButtonElement): HTMLButtonElement {
  key.disabled = true;
  return key;
}
function counted(): HTMLElement {
  const badge = countBadge();
  badge.show(12);
  return badge.node;
}
function choice(look?: "small" | "roomy"): HTMLElement {
  const { node, mark } = lever({
    name: `Size ${look ?? ""}`,
    options: [
      { value: "s", words: "Small" },
      { value: "m", words: "Medium" },
      { value: "l", words: "Large", icon: "best" },
    ],
    now: "m",
    choose: nothing,
    ...(look && { look }),
  });
  mark("B", "s");
  return node;
}
function turned(): HTMLElement {
  const { node, show } = wheel({ name: "Direction", ribsAcross: 20, turn: nothing, keys: {} });
  show({ place: 3, first: 0, last: 9, words: "Step 3", marks: [] });
  return node;
}
function wrong(field: HTMLElement): HTMLElement {
  field.ariaInvalid = "true";
  return field;
}
const field = (name: string, type = "text", value = "Harbor"): HTMLInputElement =>
  make("input", { class: "field", "aria-label": name, type, value });

const rows = (): HTMLElement[][] => [
  [
    cap({ words: "Save" }, nothing),
    cap({ words: "Save", shortcut: "Ctrl S", icon: "best" }, nothing),
    cap({ words: "Save", shortcut: "X" }, nothing, "small"),
    cap({ words: "Send", shortcut: "Z" }, nothing, "go"),
    cap({ words: "Send" }, nothing, "small", "go"),
    cap({ words: "", icon: "reset", name: "Reset" }, nothing, "square"),
  ],
  [
    cap({ words: "Hold", shortcut: "B" }, nothing, "latch"),
    pressed(cap({ words: "Hold", shortcut: "B" }, nothing, "latch")),
    off(cap({ words: "Save", shortcut: "X" }, nothing)),
    off(cap({ words: "Send" }, nothing, "go")),
  ],
  [
    quietKey({ words: "Undo", shortcut: "Z", icon: "undo" }, nothing),
    pressed(quietKey({ words: "Keys", shortcut: "K" }, nothing)),
    off(quietKey({ words: "Redo", icon: "redo" }, nothing)),
    quietKey({ words: "", icon: "close", name: "Close" }, nothing),
    usualKey({ name: "Usual", words: "Reset", back: nothing }).node,
    counted(),
    make("b", { class: "badge" }, "A"),
  ],
  [choice(), choice("small")],
  [choice("roomy")],
  [field("Name"), field("Count", "number", "12"), field("Find", "search"), wrong(field("Wrong"))],
  [
    make("textarea", { class: "field", "aria-label": "Words", rows: 1 }, "Harbor"),
    slider({
      name: "Strength",
      scale: { min: 0, max: 9, step: 1 },
      now: 4,
      usual: 2,
      read: String,
      backName: "Usual",
      change: nothing,
    }).node,
    turned(),
  ],
];

const screen = openScreen({ name: "controls", styles: [] });
const groupOn = (ground: string): HTMLElement =>
  make(
    "div",
    { class: `${ground} takes-hands`, style: "display: grid; gap: 14px; padding: 16px" },
    ...rows().map((row) =>
      make("div", { style: "display: flex; align-items: center; gap: 14px" }, ...row),
    ),
  );
screen.add(
  make("div", { class: "controls", style: "display: grid" }, groupOn("panel"), groupOn("sheet")),
);
await screen.ready;
