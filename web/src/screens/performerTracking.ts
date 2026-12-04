import { validMapPoint, mapPositionFreshness, type MapPoint } from './roadsideMapPoint.ts';

export type PerformerLocationEvent = MapPoint & { at: number; performerId: string };
type TrackingInput = {
  snapshot: MapPoint | null;
  snapshotAt: number | null;
  live: PerformerLocationEvent | null;
  performerId: string | null;
  destination: MapPoint | null;
  consult: boolean;
  moving: boolean;
  synthetic: boolean;
  now: number;
};

/** Legacy events lack authoritative sample identity/time. Ignore them instead
 * of making old coordinates look current using browser receipt time. */
export function acceptPerformerLocationEvent(previous: PerformerLocationEvent|null, event: unknown,
  performerId: string, now: number): PerformerLocationEvent|null {
  if(!event || typeof event!=='object')return previous;
  const e=event as Record<string,unknown>;
  if(e.performerId!==performerId || typeof e.receivedAt!=='string')return previous;
  const at=Date.parse(e.receivedAt);
  if(mapPositionFreshness(at,now)!=='fresh' || typeof e.lat!=='number' || typeof e.lng!=='number')return previous;
  const point={lat:e.lat,lng:e.lng};
  if(!validMapPoint(point))return previous;
  if(previous?.performerId===performerId && previous.at>=at)return previous;
  return {...point,at,performerId};
}

/** Display only: this rough geometric estimate is not a route, ETA guarantee,
 * dispatch decision or proof of arrival. */

export function projectPerformerTracking(input: TrackingInput) {
  const { snapshot, snapshotAt, live, performerId, destination, consult, moving, synthetic, now } = input;
  const previous = validMapPoint(snapshot) ? snapshot : null;
  const event = performerId!==null && validMapPoint(live) && live.performerId===performerId &&
    ['fresh','stale'].includes(mapPositionFreshness(live.at,now)) ? live : null;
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
