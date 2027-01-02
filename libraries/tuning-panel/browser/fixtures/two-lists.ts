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
const changed = ({ subject }: Values): void => void happened.push(subject);

function editorAlone(): () => void {
  const editor = valueEditor(screen, {
    lists,
    changed,
    peeked: (values) => happened.push(values ? "peeked" : "back"),
    wish: () => editor.show(),
    startsOpen: () => false,
  });
  const { find, list, tray, compare } = editor;
  screen.root.append(find.node, list.node, compare, tray.node);
  Object.assign(globalThis, { editor });
  return editor.show;
}
function wholePanel(): () => void {
  const panel = openValuePanel(screen, {
    lists,
    changed,
    arranged: () => happened.push("arranged"),
    store: savedPresets,
  });
  screen.listen(panel.keys);
  Object.assign(globalThis, { panel });
  return panel.open;
}

const open = asked.has("alone") ? editorAlone() : wholePanel();
await screen.ready;
open();
Object.assign(globalThis, { happened, parts: { screen, ValueBook, valueRow } });
