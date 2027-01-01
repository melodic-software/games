export interface ProjectedPoint {
  readonly x: number;
  readonly y: number;
  readonly isInFront: boolean;
  readonly bearing: number;
}

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface EdgeMarker {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

export interface EdgeMarkerSettings {
  readonly margin: number;
}

export const defaultEdgeMarkerSettings: EdgeMarkerSettings = { margin: 74 };

export function edgeMarkerFor(
  point: ProjectedPoint,
  viewport: Viewport,
  { margin }: EdgeMarkerSettings = defaultEdgeMarkerSettings,
): EdgeMarker | undefined {
  const center = { x: viewport.width / 2, y: viewport.height / 2 };
  const direction = point.isInFront
    ? { x: point.x - center.x, y: point.y - center.y }
    : { x: Math.sin(point.bearing), y: -Math.cos(point.bearing) };
  const reach = Math.min(
    (center.x - margin) / Math.abs(direction.x),
    (center.y - margin) / Math.abs(direction.y),
  );
  if (point.isInFront && reach >= 1) {
    return undefined;
  }
  return {
    x: center.x + direction.x * reach,
    y: center.y + direction.y * reach,
    angle: Math.atan2(direction.y, direction.x),
  };
}
