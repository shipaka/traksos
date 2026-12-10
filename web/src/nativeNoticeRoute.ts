// Deliberately narrow same-origin route allowlist. No storage or external URLs.
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const exact = new RegExp('^#/(?:order|support|ecu-handoff|shop-notice|booking)/'+uuid+'$','i');
export function nativeNoticeDestination(hash: string): string | null {
  return hash === '#/notifications' || exact.test(hash) ? hash : null;
}

// Browser sign-in may return to a currently open protected route. The screen
// still performs the ordinary role and API authorization checks.
export function protectedLoginDestination(hash:string):string|null {
  const techbase=new RegExp('^#/techbase/(?:driver|master)(?:/'+uuid+')?$','i');
  return nativeNoticeDestination(hash) || (techbase.test(hash)||hash==='#/tech/codes'||hash==='#/support'||hash==='#/orders'?hash:null);
}
