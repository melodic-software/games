import {
  button,
  colorRule,
  countBadge,
  make,
  openScreen,
  quietButton,
  radioGroup,
  resetButton,
  setLatched,
  sliderWithReset,
  thumbwheel,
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
  const { node, mark } = radioGroup({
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
  const { node, show } = thumbwheel({ name: "Direction", ribsAcross: 20, turn: nothing, keys: {} });
  show({ place: 3, first: 0, last: 9, words: "Step 3", marks: [] });
  return node;
}
function wrong(field: HTMLElement): HTMLElement {
  field.ariaInvalid = "true";
  return field;
}
const field = (name: string, type = "text", value = "Harbor"): HTMLInputElement =>
  make("input", { class: "field", "aria-label": name, type, value });

const keys = (): HTMLElement[] => [
  button({ words: "Save" }, nothing),
  button({ words: "Save", shortcut: "Ctrl S", icon: "best" }, nothing),
  button({ words: "Save", shortcut: "X" }, nothing, "small"),
  button({ words: "Send", shortcut: "Z" }, nothing, "go"),
  button({ words: "Send" }, nothing, "small", "go"),
  button({ words: "", icon: "reset", name: "Reset" }, nothing, "square"),
];
const keysInStates = (): HTMLElement[] => [
  button({ words: "Hold", shortcut: "B" }, nothing, "latch"),
  pressed(button({ words: "Hold", shortcut: "B" }, nothing, "latch")),
  off(button({ words: "Save", shortcut: "X" }, nothing)),
  off(button({ words: "Send" }, nothing, "go")),
  counted(),
  make("b", { class: "badge" }, "A"),
];
const quietKeys = (): HTMLElement[] => [
  quietButton({ words: "Undo", shortcut: "Z", icon: "undo" }, nothing),
  pressed(quietButton({ words: "Keys", shortcut: "K" }, nothing)),
  off(quietButton({ words: "Redo", icon: "redo" }, nothing)),
  quietButton({ words: "", icon: "close", name: "Close" }, nothing),
  resetButton({ name: "Usual", words: "Reset", back: nothing }).node,
];
const choices = (): HTMLElement[] => [choice(), choice("small"), choice("roomy")];
const fields = (): HTMLElement[] => [
  field("Name"),
  field("Count", "number", "12"),
  field("Find", "search"),
  wrong(field("Wrong")),
  make("textarea", { class: "field", "aria-label": "Words", rows: 1 }, "Harbor"),
  wrong(make("textarea", { class: "field", "aria-label": "Wrong words", rows: 1 }, "Harbor")),
];
const sliders = (): HTMLElement[] => [
  sliderWithReset({
    name: "Strength",
    scale: { min: 0, max: 9, step: 1 },
    now: 4,
    usual: 2,
    read: String,
    backName: "Usual",
    change: nothing,
  }).node,
  turned(),
];

const screen = openScreen({ name: "controls", styles: [] });
if (new URLSearchParams(location.search).get("set") === "light") {
  const colors = new CSSStyleSheet();
  colors.replaceSync(colorRule(":host", "light"));
  screen.root.adoptedStyleSheets.push(colors);
}
const groupOn = (ground: string, rows: readonly HTMLElement[][]): HTMLElement =>
  make(
    "div",
    { class: `${ground} takes-hands`, style: "display: grid; gap: 14px; padding: 16px" },
    ...rows.map((row) =>
      make(
        "div",
        { style: "display: grid; grid-auto-flow: column; align-items: center; gap: 14px" },
        ...row,
      ),
    ),
  );
const onBoth = (): HTMLElement[][] => [keys(), keysInStates(), choices(), fields()];
screen.add(
  make(
    "div",
    { class: "controls", style: "display: grid; width: 900px" },
    groupOn("panel", [...onBoth(), quietKeys(), sliders()]),
    groupOn("sheet", onBoth()),
  ),
);
await screen.ready;
document.body.dataset.ready = "";
