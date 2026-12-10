/** Presentation only: never invent legal identity or expose unpublished fields. */
export function publicLegalDetails(value:unknown){
  const row=value&&typeof value==='object'?value as Record<string,unknown>:{};
  const field=(key:string)=>typeof row[key]==='string'?(row[key] as string).trim():'';
  const phone=field('phone'),email=field('email'),dial=phone.replace(/[\s()-]/g,'');
  return {
    requisites:[field('entity'),field('inn')&&'ИНН '+field('inn'),field('ogrn')&&'ОГРН '+field('ogrn')].filter(Boolean).join(' · '),
    address:field('address'),phone,email,
    tel:/^\+?[0-9]{5,15}$/.test(dial)?'tel:'+dial:null,
    mail:/^[^\s@?&#%:/\\]+@[^\s@?&#%:/\\]+\.[^\s@?&#%:/\\]+$/.test(email)?'mailto:'+email:null
  };
}
export function readOfferStatuses(value:unknown):any[]{
  if(!Array.isArray(value)||!value.every(x=>x&&typeof x.audience==='string'&&typeof x.accepted==='boolean'&&
    (x.current===null||x.current&&typeof x.current.id==='string'&&typeof x.current.version==='string')))
    throw new Error('Некорректный список согласий');
  return value;
}
export function offerReceiptState(acknowledged:boolean,stillPending:boolean|null){
  if(stillPending===null)return acknowledged?'saved-read-failed':'unknown-read-failed';
  if(!stillPending)return 'confirmed';
  return acknowledged?'saved-not-confirmed':'not-confirmed';
}
