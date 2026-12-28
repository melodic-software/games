import { make, openScreen } from "@melodic-software/design-system";
import { changeList, ValueBook, valueRow } from "@melodic-software/tuning-panel";
import { kites } from "@melodic-software/tuning-values/fixture-values.ts";

const { subject } = kites;
const styles = new URL("./changes.css", import.meta.url).href;
const screen = openScreen({ name: "changes", styles: [styles] });
const book = new ValueBook([kites]);
const cameWith = book.settingsOf(subject);
const lastTime = Date.parse("2026-12-24T18:30Z");
book.load(subject, { name: "Last time", settings: { windSpeed: 12, gusts: false } });
book.remember(subject, [
  { id: "windSpeed", from: 9, to: 12, by: "friend", at: lastTime },
  { id: "gusts", from: true, to: false, by: "kite maker", at: lastTime },
]);

const shown = make("p", { role: "status" });
const rows = book.idsOf(subject).map((id) => valueRow(screen, { book, spot: { subject, id } }));
const list = changeList(screen, {
  book,
  subject,
  cameWith,
  showMe: (id) => {
    shown.textContent = `This is ${id}`;
  },
});
const show = (): void => {
  for (const piece of [...rows, list]) {
    piece.show();
  }
};
book.onChange(show);
show();
screen.add(
  make(
    "section",
    { class: "changed-kites panel takes-hands" },
    ...rows.map(({ node }) => node),
    list.node,
    shown,
  ),
);
Object.assign(globalThis, { list });
await screen.ready;
