import { isHandoffId } from './towServiceHandoffView.ts';

export type DetailRole='client'|'tow'|'service';
export type DetailSource='order'|'booking';
export type DetailScope={accountId:string;role:DetailRole;source:DetailSource;id:string};
export type HandoffBinding={bookingId:string;towOrderId:string;centerId:string;centerName:string;centerAddress:string};

export function bindingPath(s:DetailScope):string {
  if(!isHandoffId(s.accountId)||!isHandoffId(s.id)||
    !['client','tow','service'].includes(s.role)||!['order','booking'].includes(s.source)||
    (s.role==='tow'&&s.source!=='order')||(s.role==='service'&&s.source!=='booking'))
    throw new Error('handoff_binding_scope');
  return '/api/'+(s.source==='order'?'orders':'bookings')+'/'+s.id+'/tow-handoff-binding/'+s.role;
}

export function decodeBinding(value:unknown,s:DetailScope):HandoffBinding|null{
  bindingPath(s);
  if(value===null)return null;
  const keys=['bookingId','towOrderId','centerId','centerName','centerAddress'];
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||
    !keys.every(k=>Object.prototype.hasOwnProperty.call(value,k)))throw new Error('handoff_binding_response');
  const b=value as Record<string,unknown>;
  if(!isHandoffId(b.bookingId)||!isHandoffId(b.towOrderId)||!isHandoffId(b.centerId)||
    b.bookingId===b.towOrderId||(s.source==='booking'?b.bookingId:b.towOrderId)!==s.id||
    typeof b.centerName!=='string'||!b.centerName.trim()||b.centerName.length>512||
    typeof b.centerAddress!=='string'||!b.centerAddress.trim()||b.centerAddress.length>2048)
    throw new Error('handoff_binding_response');
  return b as HandoffBinding;
}
