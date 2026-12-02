// Read-only DTO for the existing owner attention card. No recovery command.
export type IncidentRef={source:'manual_intervention';id:string;updatedAt:number};
export type IncidentGrant={actorId:string;generation:string;ref:IncidentRef};
export type IncidentHint={status:'unavailable'|'stale'}|{
  status:'current';source:'manual_intervention';id:string;updatedAt:number;
  nextStep:'reconcile'|'inspect'|'review_scheduled_retry'|'reconcile_consumed_retry';
  retriesCompleted:number;scheduledNotBefore:number|null;
};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
export function incidentRef(v:unknown):IncidentRef|null{
  if(!obj(v)||v.source!=='manual_intervention'||typeof v.id!=='string'||!uuid.test(v.id)||!time(v.updatedAt))return null;
  return {source:v.source,id:v.id,updatedAt:v.updatedAt};
}
export function incidentGrant(v:unknown,actorId:string,ref:IncidentRef):IncidentGrant|null{
  if(!obj(v)||!exact(v,['actorId','generation','ref'])||v.actorId!==actorId||!uuid.test(actorId)||
    typeof v.generation!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v.generation))return null;
  const r=incidentRef(v.ref);
  if(!r||r.id!==ref.id||r.updatedAt!==ref.updatedAt)return null;
  return {actorId,generation:v.generation,ref:r};
}
export function decodeIncidentHint(v:unknown,ref:IncidentRef):IncidentHint{
  const fail=()=>{throw new Error('Некорректная подсказка по инциденту');};
  if(!obj(v))return fail();
  if((v.status==='unavailable'||v.status==='stale')&&exact(v,['status']))return {status:v.status};
  if(v.status!=='current'||!exact(v,['status','source','id','updatedAt','nextStep','retriesCompleted','scheduledNotBefore'])||
    v.source!==ref.source||v.id!==ref.id||v.updatedAt!==ref.updatedAt||
    (v.nextStep!=='reconcile'&&v.nextStep!=='inspect'&&v.nextStep!=='review_scheduled_retry'&&v.nextStep!=='reconcile_consumed_retry')||
    typeof v.retriesCompleted!=='number'||!Number.isInteger(v.retriesCompleted)||v.retriesCompleted<0||v.retriesCompleted>20||
    (v.nextStep==='review_scheduled_retry'?(!time(v.scheduledNotBefore)||v.scheduledNotBefore<ref.updatedAt):v.scheduledNotBefore!==null))return fail();
  return {status:'current',source:ref.source,id:ref.id,updatedAt:ref.updatedAt,nextStep:v.nextStep,
    retriesCompleted:v.retriesCompleted,scheduledNotBefore:v.scheduledNotBefore as number|null};
}
export const incidentHintLifetimeMs=15000;
export function incidentHintFresh(start:number,now:number){
  return Number.isFinite(start)&&Number.isFinite(now)&&start>=0&&now>=start&&now-start<incidentHintLifetimeMs;
}
export const incidentStepLabels={
  reconcile:'Сверить фактический результат операции с исходным реестром.',
  inspect:'Изучить исходную запись и историю инцидента.',
  reconcile_consumed_retry:'Допуск уже использован. Сверьте результат вручную; повторный запуск запрещён.',
  review_scheduled_retry:'Проверить ранее назначенный повтор в исходном реестре.',
} as const;
