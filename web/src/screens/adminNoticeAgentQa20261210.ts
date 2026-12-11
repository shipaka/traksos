export type NoticePayload={audience:string;service:string|null;title:string;body:string;startsAt:string;endsAt:string;published:boolean};
export function validCommissionRate(raw:string):boolean{
  return /^(?:[0-4](?:\.\d{1,2})?|5(?:\.0{1,2})?)$/.test(raw.trim());
}
export function noticeMatches(row:any,id:string,p:NoticePayload):boolean{
  return !!row&&row.id===id&&row.audience===p.audience&&(row.service??null)===p.service&&
    row.title===p.title&&row.body===p.body&&row.published===p.published&&
    Number.isFinite(Date.parse(row.starts_at))&&Date.parse(row.starts_at)===Date.parse(p.startsAt)&&
    Number.isFinite(Date.parse(row.ends_at))&&Date.parse(row.ends_at)===Date.parse(p.endsAt);
}
export function notificationReceipt(row:any,id:string):boolean{
  return !!row&&row.id===id&&typeof row.notified_at==='string'&&Number.isFinite(Date.parse(row.notified_at))&&
    Number.isSafeInteger(row.notified_count)&&row.notified_count>0;
}
export function newNoticeId():string{
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const h=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
export function validAgentMonth(period:string):boolean{
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&Number(period.slice(0,4))>=1&&Number(period.slice(0,4))<9999;
}
