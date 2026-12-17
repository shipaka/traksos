import {attention,latestEventAt,type LiveOrder} from './dispatcherAttention20261124.ts';
export type QueueOrder=LiveOrder&{performer_assigned?:boolean};
export const DEMAND_PATH='/api/admin/demand?days=7&wait=10';
export function queueAddress(address:unknown,zone?:unknown):string{
  for(const value of [address,zone])if(typeof value==='string'&&value.trim())return value.trim();
  return 'Адрес уточняется';
}
export function queuePerformer(order:QueueOrder):string{
  const name=order.performer_name?.trim();
  if(name)return name;
  return order.performer_assigned===true?'Исполнитель назначен, имя не указано':order.performer_assigned===false?'Исполнитель не назначен':'Назначение не подтверждено';
}
export function currentStageAt(o:QueueOrder):string|null{
  const times:Record<string,string|null|undefined>={
    searching:o.dispatch_started_at??latestEventAt(o,['dispatch_started','retry','performer_dropped']),
    awaiting_owner:o.owner_approval_at??latestEventAt(o,['owner_approval_requested']),
    accepted:o.accepted_at??latestEventAt(o,['accepted']),
    en_route:[o.en_route_at,o.depart_event_at,latestEventAt(o,['depart'])]
      .find(at=>at&&Number.isFinite(Date.parse(at)))??null,
    arrived:o.arrived_at??latestEventAt(o,['arrive']),
    working:latestEventAt(o,['start_work']),
    awaiting_confirmation:latestEventAt(o,['amount_proposed','emergency_work_submitted']),
  };
  const at=times[o.status];
  return at&&Number.isFinite(Date.parse(at))?at:null;
}
export function compareQueue(a:QueueOrder,b:QueueOrder,now:number):number{
  return Number(b.is_sos)-Number(a.is_sos)||Number(!!attention(b,now))-Number(!!attention(a,now))||Date.parse(a.created_at)-Date.parse(b.created_at)||a.id.localeCompare(b.id);
}
export function snapshotTime(at:number|string):string{
  const d=new Date(at);
  return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(d)+' МСК':'Время неизвестно';
}
export type QueueIncident={id:string;number:number;service:string;status:string;is_sos:boolean;address?:string|null;zone_id?:string|null;review_state?:string|null};
export type UnresolvedPreview={total:number;items:QueueIncident[]};
export function unresolvedWindow(data:{incidents:QueueIncident[];unresolvedNoPerformer?:UnresolvedPreview}|null){
  const source=data?.unresolvedNoPerformer;
  const valid=!!source&&Number.isSafeInteger(source.total)&&source.total>=0&&Array.isArray(source.items)&&source.items.length===Math.min(source.total,5)&&source.items.every(x=>x.status==='no_performer'&&x.review_state!=='resolved');
  if(valid)return {items:source!.items,total:source!.total,complete:true};
  const items=(data?.incidents??[]).filter(x=>x.status==='no_performer'&&x.review_state!=='resolved');
  return {items:items.slice(0,5),total:null,complete:false};
}
export function activeWindow(rows:QueueOrder[]):number|null{
  if(!rows.length)return 0;
  const n=rows[0].active_total;
  return typeof n==='number'&&Number.isSafeInteger(n)&&n>=rows.length&&rows.every(r=>r.active_total===n)?n:null;
}
