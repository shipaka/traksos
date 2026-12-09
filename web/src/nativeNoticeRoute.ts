// Deliberately narrow same-origin route allowlist. No storage or external URLs.
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const exact = new RegExp('^#/(?:order|support|ecu-handoff|shop-notice|booking)/'+uuid+'$','i');
export function nativeNoticeDestination(hash: string): string | null {
  return hash === '#/notifications' || exact.test(hash) ? hash : null;
}
