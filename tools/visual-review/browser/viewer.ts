import { clamp, make, type PartsScreen, partStyles } from "@melodic-software/design-system";
import {
  type ComparedPicture,
  closest,
  Looking,
  PictureTable,
} from "@melodic-software/image-comparison";

import type { Area, Pair } from "../core/review.ts";
import { word } from "./strings.ts";

interface Given {
  readonly screen: PartsScreen;
  readonly changed: (percent: number) => void;
}
interface Hung {
  readonly key: string;
  readonly name?: string | undefined;
  readonly pair: Pair;
  readonly area?: Area | undefined;
}

const percent = 100;
const stepsToClosest = [1, 2, 4];
const clearlyCloser = 1.25;
const areaInWindow = 0.6;
const sides = ["before", "after"] as const;
const sideWords = { before: word("side.before"), after: word("side.after") };
const onlyOne: Readonly<Record<string, string>> = {
  [sideWords.before]: word("side.onlyBefore"),
  [sideWords.after]: word("side.onlyAfter"),
};
const headingsOf = (names: readonly string[]): readonly string[] =>
  names.length > 1 ? names : names.flatMap((name) => onlyOne[name] ?? []);

const isWorn = (href: string): boolean =>
  [...document.styleSheets].some((sheet) => sheet.href === href);
function wearOnPage(href: string): void {
  if (!isWorn(href)) {
    document.head.append(make("link", { rel: "stylesheet", href }));
  }
}

async function pictureAt(name: string, address: string): Promise<ComparedPicture> {
  const image = new Image();
  image.src = address;
  await image.decode();
  return { name, address, width: image.naturalWidth, height: image.naturalHeight };
}

/**
 * The pictures of one pair side by side. They lie in the page itself and not in the shadow of the
 * screen, so that a feedback tool finds each of them, and its marks move with them.
 */
export function openViewer({ screen, changed }: Given) {
  const looking = new Looking({ host: screen.host, wear: wearOnPage });
  const table = new PictureTable({
    looking,
    choose: chosen,
    matched: () => undefined,
    isBare: true,
    isEven: true,
  });
  const names = make("div", { class: "sides" });
  let shown: readonly ComparedPicture[] = [];
  let area: Area | undefined;
  let newest = "";
  for (const { href } of partStyles) {
    wearOnPage(href);
  }
  table.node.slot = "pictures";
  screen.host.append(table.node);

  const full = (): number => table.fullSizeOf(shown[0]?.name ?? "");
  const percentNow = (): number => Math.round((looking.goal.zoom / full()) * percent);
  const tell = (): void => changed(percentNow());
  looking.onChange(tell);
  const size = new ResizeObserver(tell);
  size.observe(table.node);

  function goTo(zoom: number, { x, y } = { x: 0.5, y: 0.5 }): void {
    looking.moveTo({ x, y, zoom });
  }
  function chosen(_name: string, spot: { x: number; y: number }): void {
    if (looking.isWhole) {
      const fit = looking.goal.zoom;
      const zoom = stepsToClosest
        .map((step) => step * full())
        .find((one) => one > fit * clearlyCloser);
      looking.zoomAt((zoom ?? closest) / fit, spot);
    } else {
      looking.showWhole();
    }
  }

  return {
    looking,
    names,
    stop: (): void => size.disconnect(),
    get percent(): number {
      return percentNow();
    },
    get hasArea(): boolean {
      return area !== undefined;
    },
    showFullSize: (): void => goTo(full(), looking.goal),
    showChange(): void {
      const [picture] = shown;
      if (area && picture) {
        const { x, y, width, height } = area;
        const share = Math.max(width / picture.width, height / picture.height);
        goTo(clamp(areaInWindow / share, full(), closest), {
          x: (x + width / 2) / picture.width,
          y: (y + height / 2) / picture.height,
        });
      }
    },
    async show({ key, pair, name: ownName, ...about }: Hung): Promise<void> {
      newest = key;
      const pictures = await Promise.all(
        sides.flatMap((side) => {
          const address = pair[side];
          return address ? [pictureAt(ownName ?? sideWords[side], address)] : [];
        }),
      );
      if (newest === key) {
        const all = pictures.map(({ name }) => name);
        shown = pictures;
        ({ area } = about);
        table.hang(key, pictures);
        table.show({ names: all, marks: new Map() });
        names.replaceChildren(...headingsOf(all).map((heading) => make("h2", {}, heading)));
        tell();
      }
    },
  };
}
export type Viewer = ReturnType<typeof openViewer>;
