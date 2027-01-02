import { openScreen } from "@melodic-software/design-system";
import { Looking, PictureTable, silhouetteLens } from "@melodic-software/image-comparison";

const asked = new URLSearchParams(location.search);
const styles = `.table { position: absolute; inset: 0 } :host { ${asked.get("look") ?? ""} }`;
const screen = openScreen({
  name: "one-picture",
  styles: [`data:text/css,${encodeURIComponent(styles)}`],
});
const looking = new Looking(screen);
const table = new PictureTable({
  looking,
  isBare: asked.has("bare"),
  hasOverscroll: asked.has("overscroll"),
  choose(name, spot) {
    table.show({ names: ["A"], chosen: name, marks: new Map() });
    Object.assign(globalThis, { spot });
  },
  matched: () => undefined,
});
screen.add(table.node);
await screen.ready;
function showPicture(address: string): void {
  table.hang("one", [{ name: "A", address, width: 400, height: 600 }]);
  table.show({ names: ["A"], marks: new Map() });
  table.wear(silhouetteLens);
}
Object.assign(globalThis, { looking, table, showPicture });
