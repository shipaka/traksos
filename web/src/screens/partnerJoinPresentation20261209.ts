export type PartnerJoinRole = 'master' | 'service' | 'tow' | 'insurer';
export function partnerJoinAccount(role: PartnerJoinRole | null, hybrid: boolean) {
  return hybrid && (role === 'master' || role === 'service') ? 'master_service' : role;
}
export function partnerJoinNeedsSpecialties(role: PartnerJoinRole | null, hybrid: boolean) {
  return role === 'master' || (role === 'service' && hybrid);
}
export function partnerJoinOffer(role: PartnerJoinRole | null) {
  return role === 'insurer' ? '#/offer/insurer' : '#/offer/performer';
}
export function partnerJoinLabel(role: PartnerJoinRole | null, hybrid: boolean) {
  if (partnerJoinAccount(role, hybrid) === 'master_service') return 'Выездной мастер и СТО';
  return role === 'master' ? 'Выездной мастер' : role === 'service' ? 'СТО' : role === 'tow' ? 'Эвакуаторщик' : role === 'insurer' ? 'Страховой агент' : 'Кабинет не выбран';
}
export function partnerJoinConfirmed(roles: readonly string[], role: PartnerJoinRole | null, hybrid: boolean) {
  return role !== null && roles.includes(role) && (partnerJoinAccount(role, hybrid) !== 'master_service' || (roles.includes('master') && roles.includes('service')));
}
export function partnerJoinDestination(roles: readonly string[], role: PartnerJoinRole | null) {
  if (role === 'insurer' && roles.includes('insurer')) return '#/insurance';
  if (role === 'service' && roles.includes('service')) return '#/as/service';
  if ((role === 'master' || role === 'tow') && roles.includes(role)) return '#/work/profile';
  return null;
}
