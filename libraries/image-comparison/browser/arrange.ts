import {
  bestOf,
  equalPart,
  oneUpTo,
  withoutGaps,
} from "@melodic-software/design-system/packing.ts";

export interface Room {
  readonly width: number;
  readonly height: number;
}
export interface Place extends Room {
  readonly left: number;
  readonly top: number;
  /** The whole picture at this place, when the window round it is larger. */
  readonly picture?: Room;
}
interface Wanted {
  readonly room: Room;
  readonly aspects: readonly number[];
  readonly gap: number;
  readonly chosen: number;
  readonly isFilling: boolean;
}

const evenIsEnoughFrom = 0.55;
const fewestForColumns = 3;

const sizeOf = ({ width, height }: Room): number => width * height;
const sum = (numbers: readonly number[]): number => numbers.reduce((all, one) => all + one, 0);

function cutIntoRows(count: number, rows: number): number[][] {
  const longest = Math.ceil(count / rows);
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: longest }, (_, index) => row * longest + index).filter(
      (index) => index < count,
    ),
  );
}

function inRows({ room, aspects, gap }: Wanted, count: number): Place[] {
  const rows = cutIntoRows(aspects.length, count);
  const aspectsIn = (row: readonly number[]): number[] => row.map((index) => aspects[index] ?? 1);
  const height = Math.min(
    equalPart(room.height, count, gap),
    ...rows.map((row) => withoutGaps(room.width, row.length, gap) / sum(aspectsIn(row))),
  );
  const top = (room.height - height * count - gap * (count - 1)) / 2;
  return rows.flatMap((row, place) => {
    let left = (room.width - height * sum(aspectsIn(row)) - gap * (row.length - 1)) / 2;
    return aspectsIn(row).map((aspect) => {
      const here = { left, top: top + place * (height + gap), width: height * aspect, height };
      left += here.width + gap;
      return here;
    });
  });
}

function inFullWindows({ room, aspects, gap }: Wanted): Place[] {
  const width = equalPart(room.width, aspects.length, gap);
  const { height } = room;
  return aspects.map((aspect, index) => {
    const tall = Math.min(height, width / aspect);
    const picture = { width: tall * aspect, height: tall };
    return { left: index * (width + gap), top: 0, width, height, picture };
  });
}

interface Big {
  readonly big: number;
  readonly small: number;
  readonly columns: number;
}

function bigBesideColumns(columns: number, { room, aspects, gap, chosen }: Wanted): Big {
  const others = aspects.filter((_, index) => index !== chosen);
  const rows = Math.ceil(others.length / columns);
  const widest = Math.max(...others);
  const smallAt = (big: number): number => equalPart(big, rows, gap);
  const widthAt = (big: number): number =>
    big * (aspects[chosen] ?? 1) + columns * (gap + smallAt(big) * widest);
  const slope = (aspects[chosen] ?? 1) + (columns * widest) / rows;
  const big = Math.min(room.height, (room.width - widthAt(0)) / slope);
  return { big, small: smallAt(big), columns };
}

function oneBig(wanted: Wanted): Place[] {
  const { room, aspects, gap, chosen } = wanted;
  const others = aspects.filter((_, index) => index !== chosen);
  const [best] = others
    .map((_, index) => bigBesideColumns(index + 1, wanted))
    .toSorted((one, other) => other.big + other.small / 2 - one.big - one.small / 2);
  const { big, small, columns } = best ?? { big: room.height, small: 0, columns: 1 };
  const wide = big * (aspects[chosen] ?? 1);
  const column = small * Math.max(...others) + gap;
  const left = (room.width - wide - columns * column) / 2;
  const top = (room.height - big) / 2;
  return aspects.map((own, index) => {
    if (index === chosen) {
      return { left, top, width: wide, height: big };
    }
    const place = index < chosen ? index : index - 1;
    return {
      left: left + wide + gap + (place % columns) * column,
      top: top + Math.floor(place / columns) * (small + gap),
      width: small * own,
      height: small,
    };
  });
}

/** Finds the largest way to lay the pictures out. */
export function arrange(wanted: Wanted): Place[] {
  const { aspects, chosen, isFilling } = wanted;
  if (isFilling || aspects.length === 0) {
    return inFullWindows(wanted);
  }
  const sizeAt = (places: readonly Place[]): number => sizeOf(places[Math.max(0, chosen)] as Place);
  const even = bestOf(
    oneUpTo(aspects.length).map((rows) => inRows(wanted, rows)),
    sizeAt,
  );
  if (chosen < 0 || aspects.length < fewestForColumns) {
    return even;
  }
  const big = oneBig(wanted);
  return sizeAt(even) < sizeAt(big) * evenIsEnoughFrom ? big : even;
}
