// Static, read-only roadside guidance; no API, geolocation or order mutations.
const roadPages = new Set(['', 'sos', 'new', 'order', 'orders']);
export function showRoadsideSafety(role: string, page: string): boolean {
  return ['owner', 'driver', 'client'].includes(role) && roadPages.has(page);
}
// SOS is shared across devices. Desktop keeps existing contextual help on
// other routes, while mobile order forms need their own inline entry.
export function roadsideSafetyPlacement(page: string, mobile: boolean): 'inline' | 'context' | null {
  if (page === 'sos' || (page === 'new' && mobile)) return 'inline';
  return !mobile && roadPages.has(page) ? 'context' : null;
}
export const roadsideEmergency = { region: 'Россия', number: '112', href: 'tel:112' } as const;
export const roadsideSteps = [
  { title: 'Сначала безопасность', text: 'Если возможно безопасно остановиться, прекратите движение, включите аварийную сигнализацию. Не выходите на проезжую часть и не подвергайте себя опасности ради осмотра или фотографий.' },
  { title: 'Если есть непосредственная угроза', text: 'При ДТП с пострадавшими, пожаре, угрозе жизни или опасном препятствии на дороге обращайтесь в экстренные службы. В России единый номер — 112. Следуйте указаниям диспетчера; коммерческая заявка TrakSOS не заменяет экстренный вызов.' },
  { title: 'Не пытайтесь продолжать движение', text: 'При подозрении на опасную неисправность тормозов, рулевого управления, колёс или сцепного устройства не продолжайте поездку до оценки специалистом. Не выполняйте ремонт под машиной на дороге.' },
  { title: 'Сообщите местоположение', text: 'Из безопасного места уточните трассу, направление, ближайший километр или ориентир, тип машины и груза, если это известно. Не рискуйте ради уточнения координат.' },
  { title: 'Организуйте помощь', text: 'Когда непосредственной угрозы нет, выберите подходящую помощь в обычном разделе SOS. При отсутствии сети обращайтесь за помощью доступным безопасным способом; сохранённый черновик не означает, что мастер вызван.' },
] as const;
