type Contact = { label: string; href: string };
export function publicOperatorContacts(value: {phone?: unknown; email?: unknown} | null | undefined) {
  const clean = (v: unknown) => typeof v === 'string' ? v.trim() : '';
  const phone = clean(value?.phone), email = clean(value?.email);
  const number=phone.replace(/[\s()-]/g,'');
  const dial:Contact|null = /^\+?[0-9]{5,15}$/.test(number) ? {label:phone,href:'tel:'+number} : null;
  const localPart = /^[a-z0-9_+.'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email);
  const mail:Contact|null = localPart ? {label:email,href:'mailto:'+email} : null;
  return {dial,mail,invalid: (!!phone&&!dial)||(!!email&&!mail)};
}
