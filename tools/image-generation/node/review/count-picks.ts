import type { ImagePick } from "../generated/image-pick.ts";
import type { ImagePickTally } from "../generated/image-pick-tally.ts";

export interface PicksToCount {
  readonly picks: readonly ImagePick[];
  readonly by: string;
}
type Row = ImagePickTally["rows"][number];

/** Adds up what one person picked. */
export function tallyPicks({ picks, by }: PicksToCount): ImagePickTally {
  const rows = new Map<string, Row>();
  function rowOf(kind: string, maker: string): Row {
    const key = JSON.stringify([kind, maker]);
    const nothing = { shown: 0, picked: 0, best: 0, kept: [], disliked: [] };
    const row = rows.get(key) ?? { kind, maker, ...nothing };
    rows.set(key, row);
    return row;
  }
  for (const { kind, picked, passedOver, disliked = [] } of picks.filter((one) => one.by === by)) {
    for (const [place, { maker, keep }] of picked.entries()) {
      const row = rowOf(kind, maker);
      row.shown += 1;
      row.picked += 1;
      row.best += place === 0 ? 1 : 0;
      row.kept.push(...(keep ? [keep] : []));
    }
    for (const maker of passedOver) {
      rowOf(kind, maker).shown += 1;
    }
    for (const { maker, why } of disliked) {
      rowOf(kind, maker).disliked.push(why);
    }
  }
  const sorted = [...rows.values()].sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) ||
      b.best - a.best ||
      b.picked - a.picked ||
      a.maker.localeCompare(b.maker),
  );
  return { format: "image-pick-tally", version: 1, by, rows: sorted };
}
