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
export type Showing = "both" | (typeof sides)[number];
const sideWords = { before: word("side.before"), after: word("side.after") };
const onlyOne: Readonly<Record<string, string>> = {
  [sideWords.before]: word("side.onlyBefore"),
  [sideWords.after]: word("side.onlyAfter"),
};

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
  let showing: Showing = "both";
  let area: Area | undefined;
  let newest = "";
  for (const { href } of partStyles) {
    wearOnPage(href);
  }
  table.node.slot = "pictures";
  screen.host.append(table.node);

  const isPaired = (): boolean => shown.length > 1;
  const namesNow = (): readonly string[] =>
    isPaired() && showing !== "both" ? [sideWords[showing]] : shown.map(({ name }) => name);
  const full = (): number => table.fullSizeOf(namesNow()[0] ?? "");
  const percentNow = (): number => Math.round((looking.goal.zoom / full()) * percent);
  const tell = (): void => changed(percentNow());
  looking.onChange(tell);
  const size = new ResizeObserver(tell);
  size.observe(table.node);

  function lay(): void {
    const all = namesNow();
    const headings = isPaired() ? all : all.flatMap((name) => onlyOne[name] ?? []);
    table.show({ names: all, marks: new Map() });
    names.replaceChildren(...headings.map((heading) => make("h2", {}, heading)));
    tell();
  }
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
    get isPaired(): boolean {
      return isPaired();
    },
    get showing(): Showing {
      return showing;
    },
    showOnly(next: Showing): void {
      const { isWhole, goal } = looking;
      const scale = goal.zoom / full();
      showing = next;
      lay();
      if (!isWhole) {
        looking.put({ ...goal, zoom: scale * full() });
      }
    },
    showFullSize: (): void => goTo(full(), looking.goal),
    zoomToChange(): void {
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
        shown = pictures;
        ({ area } = about);
        table.hang(key, pictures);
        lay();
      }
    },
  };
}
export type Viewer = ReturnType<typeof openViewer>;
