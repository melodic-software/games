import { colorRule, openScreen } from "@melodic-software/design-system";
import {
  openValuePanel,
  savedPresets,
  ValueBook,
  type Values,
  valueEditor,
  valueRow,
} from "@melodic-software/tuning-panel";

const asked = new URLSearchParams(location.search);
const count = Number(asked.get("count"));
const labels = Array.from({ length: count }, (_, index) => `Value ${index + 1}`);
const listOf = (subject: string, names: readonly string[]): Values => ({
  format: "values",
  version: 1,
  subject,
  values: Object.fromEntries(
    names.map((label) => [
      label,
      { kind: "number", label, group: "All", start: 5, now: 5, min: 0, max: 10, step: 1, unit: "" },
    ]),
  ),
});
const screen = openScreen({ name: "test" });
if (asked.get("set") === "light") {
  const colors = new CSSStyleSheet();
  colors.replaceSync(colorRule(":host", "light"));
  screen.root.adoptedStyleSheets.push(colors);
}
const happened: string[] = [];
const lists = [listOf("Stapler", labels), listOf("Toaster", [...labels, "Crumbs"])];
Object.assign(globalThis, { happened, parts: { screen, ValueBook, valueRow } });
await screen.ready;
if (asked.has("alone")) {
  const editor = valueEditor(screen, {
    lists,
    changed: ({ subject }) => happened.push(subject),
    peeked: (values) => happened.push(values ? "peeked" : "back"),
    wish: () => editor.show(),
    startsOpen: () => false,
  });
  const { find, list, tray, compare } = editor;
  screen.root.append(find.node, list.node, compare, tray.node);
  editor.show();
} else {
  const panel = openValuePanel(screen, {
    lists,
    changed: ({ subject }) => happened.push(subject),
    arranged: () => happened.push("arranged"),
    store: savedPresets,
  });
  screen.listen(panel.keys);
  panel.open();
  Object.assign(globalThis, { panel });
}
