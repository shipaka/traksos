export type MapPoint = { lat: number; lng: number };

export function validMapPoint(point: MapPoint | null | undefined): point is MapPoint {
  return !!point && Number.isFinite(point.lat) && Number.isFinite(point.lng)
    && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180;
}

/** Bounds never wrap across the antimeridian or extend outside geographic ranges. */
export function mapBounds(point: MapPoint): string {
  if (!validMapPoint(point)) throw new RangeError('Invalid map point');
  return [
    Math.max(-180, point.lng - .029),
    Math.max(-90, point.lat - .014),
    Math.min(180, point.lng + .029),
    Math.min(90, point.lat + .014),
  ].map(v => v.toFixed(6)).join(',');
}

export function mapPositionFreshness(updatedAt: number | null | undefined, now: number):
  'not_timestamped' | 'fresh' | 'stale' | 'invalid' {
  if (updatedAt == null) return 'not_timestamped';
  if (!Number.isFinite(updatedAt) || updatedAt <= 0 || !Number.isFinite(now)
    || updatedAt > now + 30_000) return 'invalid';
  return now - updatedAt > 120_000 ? 'stale' : 'fresh';
}
