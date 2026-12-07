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
