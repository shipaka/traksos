export type DestinationPoint = {
  lat: number | string | null | undefined;
  lng: number | string | null | undefined;
  address?: string | null;
  name?: string | null;
};

function coordinate(raw: unknown, limit: number): number | null {
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  if (typeof raw === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim())) return null;
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

function cleanLabel(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Pure display/link projection. Never substitutes a postal address for coordinates. */
export function destinationActions(point: DestinationPoint) {
  const lat = coordinate(point.lat, 90);
  const lng = coordinate(point.lng, 180);
  if (lat === null || lng === null) return null;
  const coordinates = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const name = cleanLabel(point.name);
  const address = cleanLabel(point.address);
  return {
    coordinates, name, address,
    mapsUrl: `https://yandex.ru/maps/?rtext=~${lat},${lng}&rtt=auto`,
    geoUrl: `geo:${lat},${lng}?q=${lat},${lng}`,
    shareText: [name, address, 'Координаты: ' + coordinates].filter(Boolean).join('\n'),
  };
}

/** Distinct address search and route. The user must verify a geocoded address
 * in the external map; an address is not an authoritative destination pin. */
export function addressMapLinks(address:string|null|undefined) {
  // API data can violate the declared type. A malformed address must not
  // break the order card or silently navigate to a different address.
  if(typeof address!=='string')return null;
  const value=address.trim();
  if(!value)return null;
  let encoded:string;
  try{encoded=encodeURIComponent(value);}catch{return null;}
  return {address:value,searchUrl:'https://yandex.ru/maps/?text='+encoded,routeUrl:'https://yandex.ru/maps/?rtext=~'+encoded+'&rtt=auto'};
}
export function externalNavigationProps(nativeApp:boolean):{target?:string;rel?:string} {
  return nativeApp?{}:{target:'_blank',rel:'noopener noreferrer'};
}

/** Fence asynchronous copy/share completion to one visible destination and auth epoch.
 * An already-dispatched OS action cannot be recalled; only subsequent effects are fenced. */
export function createDestinationActionGuard(readSession:()=>unknown) {
  let generation=0, active=false;
  return {
    activate(){generation++;active=true;},
    invalidate(){generation++;active=false;},
    begin(){
      const started=++generation, session=readSession();
      return ()=>active&&generation===started&&Object.is(readSession(),session);
    },
  };
}
