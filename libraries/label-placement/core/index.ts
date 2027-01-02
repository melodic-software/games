export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Label extends Rect {
  readonly isOffProtectedArea?: boolean;
}

export interface PlacedLabel extends Rect {
  readonly isOffProtectedArea: boolean;
}

export interface Surroundings {
  readonly boundary: Rect;
  readonly protectedArea?: Rect | undefined;
}

export interface PlacementSettings {
  readonly gap: number;
  readonly returnGap: number;
}

export const defaultPlacementSettings: PlacementSettings = { gap: 8, returnGap: 120 };

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Origins {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export function placeLabels(
  labels: readonly Label[],
  { boundary, protectedArea }: Surroundings,
  settings: PlacementSettings = defaultPlacementSettings,
): readonly (PlacedLabel | undefined)[] {
  const obstacles: Rect[] = protectedArea === undefined ? [] : [protectedArea];
  return labels.map((label) => {
    const inside = originsInside(boundary, label);
    const wanted = {
      x: clamp(label.x, inside.left, inside.right),
      y: clamp(label.y, inside.top, inside.bottom),
    };
    const mustMove =
      protectedArea !== undefined &&
      isBlocked(
        wanted,
        originsBlocked(
          protectedArea,
          label,
          label.isOffProtectedArea ? settings.returnGap : settings.gap,
        ),
      );
    const regions = mustMove
      ? originsBeside(originsBlocked(protectedArea, label, settings.gap), inside)
      : [inside];
    const blocked = obstacles.map((obstacle) => originsBlocked(obstacle, label, settings.gap));
    const origin = firstOf(regions, (region) => nearestFreeOrigin(label, region, blocked));
    if (origin === undefined) {
      return undefined;
    }
    const { width, height } = label;
    const placed = { ...origin, width, height, isOffProtectedArea: mustMove };
    obstacles.push(placed);
    return placed;
  });
}

const originsInside = (area: Rect, label: Rect): Origins => ({
  left: area.x,
  right: area.x + area.width - label.width,
  top: area.y,
  bottom: area.y + area.height - label.height,
});

const originsBlocked = (obstacle: Rect, label: Rect, gap: number): Origins => ({
  left: obstacle.x - label.width - gap,
  right: obstacle.x + obstacle.width + gap,
  top: obstacle.y - label.height - gap,
  bottom: obstacle.y + obstacle.height + gap,
});

const originsBeside = (blocked: Origins, inside: Origins): readonly Origins[] => [
  { ...inside, bottom: Math.min(inside.bottom, blocked.top) },
  { ...inside, left: Math.max(inside.left, blocked.right) },
  { ...inside, right: Math.min(inside.right, blocked.left) },
  { ...inside, top: Math.max(inside.top, blocked.bottom) },
];

const isBlocked = ({ x, y }: Point, { left, right, top, bottom }: Origins): boolean =>
  x > left && x < right && y > top && y < bottom;

const isInside = ({ x, y }: Point, { left, right, top, bottom }: Origins): boolean =>
  x >= left && x <= right && y >= top && y <= bottom;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

function nearestFreeOrigin(
  preferred: Point,
  region: Origins,
  blocked: readonly Origins[],
): Point | undefined {
  const xs = [
    clamp(preferred.x, region.left, region.right),
    ...blocked.flatMap(({ left, right }) => [left, right]),
  ];
  const ys = [
    clamp(preferred.y, region.top, region.bottom),
    ...blocked.flatMap(({ top, bottom }) => [top, bottom]),
  ];
  const distanceTo = ({ x, y }: Point): number => (x - preferred.x) ** 2 + (y - preferred.y) ** 2;
  let nearest: Point | undefined;
  for (const origin of xs.flatMap((x) => ys.map((y) => ({ x, y })))) {
    const isNearer = nearest === undefined || distanceTo(origin) < distanceTo(nearest);
    if (
      isNearer &&
      isInside(origin, region) &&
      !blocked.some((origins) => isBlocked(origin, origins))
    ) {
      nearest = origin;
    }
  }
  return nearest;
}

function firstOf<Item, Found>(
  items: readonly Item[],
  find: (item: Item) => Found | undefined,
): Found | undefined {
  for (const item of items) {
    const found = find(item);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}
