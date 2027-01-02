import { freePosition, isCorner, isSide, type Position, placedApart } from "../../core/docking.ts";

interface Occupant {
  readonly name: string;
  readonly title: string;
  readonly wants: () => Position;
  readonly follow: () => void;
}

export function openCorners(firstToLast: readonly string[]) {
  let all: readonly Occupant[] = [];
  const placed = (): readonly (readonly [Occupant, Position])[] => {
    const positions = placedApart(all.map(({ wants }) => wants()));
    return all.map((one, at) => [one, positions[at] ?? one.wants()]);
  };
  return {
    enter(occupant: Occupant) {
      const rank = ({ name }: Occupant): number => firstToLast.indexOf(name);
      all = [...all, occupant].toSorted((one, other) => rank(one) - rank(other));
      const others = () => placed().filter(([one]) => one !== occupant);
      return {
        position: (): Position =>
          placed().find(([one]) => one === occupant)?.[1] ?? occupant.wants(),
        takenBy: (position: Position): string | undefined =>
          isCorner(position) || isSide(position)
            ? others().find(([, taken]) => taken === position)?.[0].title
            : undefined,
        free: (wanted: Position): Position =>
          freePosition(
            wanted,
            others().map(([, taken]) => taken),
          ),
        moved(): void {
          for (const [one] of others()) {
            one.follow();
          }
        },
      };
    },
  };
}
export type Corners = ReturnType<typeof openCorners>;
