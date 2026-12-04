import { validMapPoint, mapPositionFreshness, type MapPoint } from './roadsideMapPoint.ts';

type TimedPoint = MapPoint & { at: number };
type TrackingInput = {
  snapshot: MapPoint | null;
  snapshotAt: number | null;
  live: TimedPoint | null;
  destination: MapPoint | null;
  consult: boolean;
  moving: boolean;
  synthetic: boolean;
  now: number;
};

/** Display only: this rough geometric estimate is not a route, ETA guarantee,
 * dispatch decision or proof of arrival. Live timestamps are browser receipt
 * times until a versioned server event supplies a validated sample timestamp.
 */
export function projectPerformerTracking(input: TrackingInput) {
  const { snapshot, snapshotAt, live, destination, consult, moving, synthetic, now } = input;
  const previous = validMapPoint(snapshot) ? snapshot : null;
  const event = validMapPoint(live) && Number.isFinite(live.at) && live.at > 0 ? live : null;
  // A newer HTTP snapshot must not be overwritten by an older local event.
  const useEvent = event !== null && (!previous || snapshotAt === null ||
    !Number.isFinite(snapshotAt) || event.at >= snapshotAt);
  const point = consult ? null : useEvent ? {lat:event!.lat,lng:event!.lng} : previous;
  const at = point ? useEvent ? event!.at : snapshotAt : null;
  const freshness = mapPositionFreshness(at,now);
  const fresh = point !== null && freshness === 'fresh' && !synthetic;
  if (!fresh || !moving || !validMapPoint(destination) || !point) {
    return { point, at, freshness, fresh, estimate: null };
  }
  // Wrap longitude to the shorter interval across the antimeridian.
  const deltaLng = ((destination.lng-point.lng+540)%360)-180;
  const avgLat = (point.lat+destination.lat)/2*Math.PI/180;
  const km = Math.hypot((point.lat-destination.lat)*111,deltaLng*111*Math.cos(avgLat))*1.3;
  const minutes = Math.max(5,Math.round(km/40*60));
  return {point,at,freshness,fresh,estimate:{km,minutes}};
}
