import { unitOf } from "@melodic-software/design-system";

interface Room {
  readonly width: number;
  readonly height: number;
}

const usualShape = 16 / 9;
const gapInUnits = 1;
const nameInUnits = 2.1;
const titleInUnits = 2.3;
const betweenInUnits = 1.5;
const smallestInUnits = 10;
const mostRowsInSight = 4;
const mostTries = 6;

/** So many columns that the pictures are as large as they can be, and how wide each one is then. */
export function tilesIn(
  { width, height }: Room,
  count: number,
  { gap, name }: { readonly gap: number; readonly name: number },
): { readonly columns: number; readonly wide: number } {
  const wideAt = (columns: number): number => {
    const rows = Math.ceil(count / columns);
    const high = (height - (rows - 1) * gap) / rows - name;
    return Math.min((width - (columns - 1) * gap) / columns, high * usualShape);
  };
  const every = Array.from({ length: count }, (_, index) => index + 1);
  const columns = every.reduce((best, one) => (wideAt(one) > wideAt(best) ? one : best), 1);
  return { columns, wide: Math.floor(wideAt(columns)) };
}

interface RowSizes {
  readonly gap: number;
  readonly name: number;
  readonly title: number;
  readonly between: number;
}
/** How wide the pictures are when so many rows of them, each with its title, are in sight at once. */
export function rowTilesIn(
  { width, height }: Room,
  { rows, most }: { readonly rows: number; readonly most: number },
  { gap, name, title, between }: RowSizes,
): number {
  const inSight = Math.min(rows, mostRowsInSight);
  const high = (height - (inSight - 1) * between) / inSight - title - name;
  return Math.floor(Math.min((width - (most - 1) * gap) / most, high * usualShape));
}

type Lay = (room: Room, unit: number, smallest: number) => void;

export interface Fitting {
  fit(): void;
  dispose(): void;
}

function onRoom(place: HTMLElement, lay: Lay): Fitting {
  const measure = (): boolean => {
    const unit = unitOf(place);
    const high = place.clientHeight;
    const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(place);
    const room = {
      width: place.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight),
      height: high - Number.parseFloat(paddingTop) - Number.parseFloat(paddingBottom),
    };
    if (room.width > 0) {
      lay(room, unit, Math.min(smallestInUnits * unit, room.width));
    }
    return place.clientHeight >= high;
  };
  const fit = (): void => {
    let tries = 0;
    while (tries < mostTries && !measure()) {
      tries += 1;
    }
  };
  const seen = new ResizeObserver(fit);
  seen.observe(place);
  return { fit, dispose: () => seen.disconnect() };
}

interface Tiles {
  readonly place: HTMLElement;
  readonly tiles: HTMLElement;
  readonly laid?: (wide: number) => void;
}

/** Keeps tiles as large as their place allows, whatever its size is. Without room they scroll. */
export const fitTiles = ({ place, tiles, laid }: Tiles): Fitting =>
  onRoom(place, (room, unit, smallest) => {
    if (tiles.childElementCount > 0) {
      const size = { gap: gapInUnits * unit, name: nameInUnits * unit };
      const { columns, wide } = tilesIn(room, tiles.childElementCount, size);
      const tile = Math.max(wide, smallest);
      tiles.style.setProperty("--columns", String(columns));
      tiles.style.setProperty("--tile", `${tile}px`);
      laid?.(columns * tile + (columns - 1) * size.gap);
    }
  });

/** The same for rows of tiles, one row for each question. */
export const fitRows = (
  { place, tiles }: Tiles,
  size: { readonly rows: number; readonly most: number },
): Fitting =>
  onRoom(place, (room, unit, smallest) => {
    const wide = rowTilesIn(room, size, {
      gap: gapInUnits * unit,
      name: nameInUnits * unit,
      title: titleInUnits * unit,
      between: betweenInUnits * unit,
    });
    tiles.style.setProperty("--tile", `${Math.max(wide, smallest)}px`);
  });
